const assert = require("assert");
const {makeContext} = require("./client-harness");

const config = {
  familyLabel: "Testfamilie",
  people: [
    {key:"personA", naam:'Alex & "Sam"', entryKey:"bufferA", inlegKey:"inlegA", csvKey:"bufferA", avatarClass:"person-a", createdAt:0},
  ],
  investments: [
    {id:"inv_test", key:"inv_test", entryKey:"inv_test", inlegKey:"inlegInv", doelKey:"doelInv", csvKey:"inv_test", naam:"Index <fonds>", inleg:25, doel:1000, createdAt:0, updatedAt:0},
  ],
  kids: [],
  pots: [],
  settings: {
    inlegA:100, inlegInv:25, doelInv:1000, spaarInleg:50,
    spaarDoel:5000, spaarDoelActief:true, bufferDoel:1000, pensioenJaar:2060,
  },
  entries: [
    {id:"feb", jaar:2025, maand:2, bufferA:200, spaar:300, inv_test:400, updatedAt:2},
    {id:"jan", jaar:2025, maand:1, bufferA:100, spaar:200, inv_test:300, updatedAt:1},
  ],
  demo: null,
};

function unzipStored(bytes) {
  const buffer = Buffer.from(bytes);
  const files = {};
  let offset = 0;
  while(offset + 4 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034B50) {
    assert.strictEqual(buffer.readUInt16LE(offset + 8), 0, "XLSX-onderdelen worden ongecomprimeerd opgeslagen");
    assert.strictEqual(buffer.readUInt16LE(offset + 6), 0x0800, "bestandsnamen gebruiken UTF-8");
    const size = buffer.readUInt32LE(offset + 18);
    assert.strictEqual(buffer.readUInt32LE(offset + 22), size);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.toString("utf8", nameStart, nameStart + nameLength);
    files[name] = buffer.toString("utf8", dataStart, dataStart + size);
    offset = dataStart + size;
  }
  assert.strictEqual(buffer.readUInt32LE(offset), 0x02014B50, "centrale ZIP-directory ontbreekt");
  assert.strictEqual(buffer.readUInt32LE(buffer.length - 22), 0x06054B50, "ZIP-einde ontbreekt");
  return {files, entries:buffer.readUInt16LE(buffer.length - 22 + 10)};
}

async function main() {
  const context = makeContext(config);
  const sheets = JSON.parse(JSON.stringify(context.api.excelSheets()));
  assert.deepStrictEqual(sheets.map(sheet => sheet.name), ["Maandstanden", "Rekeningen"]);
  assert.deepStrictEqual(sheets[0].rows[0], ["Jaar", "Maand", 'Alex & "Sam"', "Gezamenlijk spaargeld", "Index <fonds>"]);
  assert.deepStrictEqual(sheets[0].rows[1], [2025, 1, 100, 200, 300]);
  assert.deepStrictEqual(sheets[0].rows[2], [2025, 2, 200, 300, 400]);
  const person = sheets[1].rows.find(row => row[1] === 'Alex & "Sam"');
  const investment = sheets[1].rows.find(row => row[1] === "Index <fonds>");
  const savings = sheets[1].rows.find(row => row[0] === "Spaargeld");
  assert.strictEqual(person[3], 200);
  assert.strictEqual(person[4], 100);
  assert.strictEqual(investment[3], 400);
  assert.strictEqual(investment[4], 25);
  assert.strictEqual(investment[5], 1000);
  assert.strictEqual(savings[3], 300);
  assert.strictEqual(savings[4], 50);
  assert.strictEqual(savings[5], 5000);

  context.api.getState().correcties.bufferA = {waarde:250, updatedAt:3};
  const corrected = JSON.parse(JSON.stringify(context.api.excelSheets()));
  assert.strictEqual(corrected[0].rows[2][2], 200, "een correctie wijzigt de geëxporteerde historie niet");
  assert.strictEqual(corrected[1].rows.find(row => row[1] === 'Alex & "Sam"')[3], 250, "de actuele waarde bevat wel de correctie");
  assert.strictEqual(context.api.excelCrc32(new TextEncoder().encode("123456789")), 0xCBF43926);

  const bytes = context.api.toExcelBytes(context.api.excelSheets());
  const archive = unzipStored(bytes);
  assert.strictEqual(archive.entries, 7);
  assert.deepStrictEqual(Object.keys(archive.files).sort(), [
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/workbook.xml",
    "xl/worksheets/sheet1.xml",
    "xl/worksheets/sheet2.xml",
  ].sort());
  assert.ok(archive.files["xl/workbook.xml"].includes('name="Maandstanden"'));
  assert.ok(archive.files["xl/workbook.xml"].includes('name="Rekeningen"'));
  assert.ok(archive.files["xl/worksheets/sheet1.xml"].includes("Alex &amp; &quot;Sam&quot;"));
  assert.ok(archive.files["xl/worksheets/sheet1.xml"].includes("Index &lt;fonds&gt;"));
  assert.ok(!archive.files["xl/worksheets/sheet1.xml"].includes("Index <fonds>"));
  assert.ok(archive.files["xl/worksheets/sheet1.xml"].includes("<v>100</v>"));
  assert.ok(archive.files["xl/worksheets/sheet1.xml"].includes('s="2"'));
  assert.ok(archive.files["xl/worksheets/sheet2.xml"].includes("Gezamenlijk spaargeld"));
  assert.ok(archive.files["xl/styles.xml"].includes("numFmtId=\"164\""));

  context.setTab("instellingen");
  const settingsHtml = context.elements.get("app").innerHTML;
  assert.ok(settingsHtml.includes('onclick="exportExcel()">Download .xlsx</button>'));
  assert.ok(settingsHtml.includes("Bevat je maandstanden en rekeninggegevens."));
  context.exportExcel();
  assert.strictEqual(context.objectUrls.length, 1);
  const download = context.objectUrls[0];
  assert.strictEqual(download.blob.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const link = context.createdElements.find(item => item.tagName === "a");
  assert.ok(link.clicked && link.removed, "de tijdelijke downloadlink wordt geklikt en opgeruimd");
  assert.match(link.download, /^finhub-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const downloaded = Buffer.from(await download.blob.arrayBuffer());
  assert.ok(downloaded.equals(Buffer.from(bytes)), "de download bevat exact het gevalideerde XLSX-bestand");
  assert.ok(context.elements.get("app").innerHTML.includes("Excel-bestand gedownload."));
  console.log("Excel-tests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
