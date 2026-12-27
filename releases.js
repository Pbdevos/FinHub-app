const isReleaseMilestone = version => /^v\d+\.\d+(\.\d+)?$/.test(String(version || ""));
const isGroteRelease = version => /^v\d+\.\d+$/.test(String(version || ""));

function normReleases(list) {
  const map = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object" || !isReleaseMilestone(raw.versie)) continue;
    const release = {versie:String(raw.versie), tijd:Number(raw.tijd) || 0, tekst:String(raw.tekst || `🚀 Financiële Hub ${raw.versie} uitgebracht`)};
    const current = map.get(release.versie);
    if (!current || release.tijd >= current.tijd) map.set(release.versie, release);
  }
  return [...map.values()].sort((a, b) => a.tijd - b.tijd);
}

function mergeReleases(localList, remoteList) {
  const map = new Map();
  for (const release of normReleases(localList)) map.set(release.versie, release);
  for (const release of normReleases(remoteList)) {
    const current = map.get(release.versie);
    if (!current || release.tijd >= current.tijd) map.set(release.versie, release);
  }
  return [...map.values()].sort((a, b) => a.tijd - b.tijd);
}

function releasePushPayload(release) {
  return {
    id:`release:${release.versie}`,
    titel:`🚀 Financiële Hub ${release.versie} uitgebracht`,
    body:release.tekst,
    tag:`release-${release.versie}`,
    priority:"high",
    urgency:"high",
    ttl:172800,
  };
}

async function controleerReleaseBijStart({indexSource, state, saveState, push, time = Date.now()}) {
  const match = String(indexSource || "").match(/const APP_VERSION = "([^"]+)"/);
  const versie = match?.[1] || "";
  if (!isGroteRelease(versie)) return null;
  const current = state || {};
  const releases = Array.isArray(current.releases) ? current.releases : [];
  if (releases.some(release => release?.versie === versie)) return null;
  const release = {versie, tijd:time, tekst:`🚀 Financiële Hub ${versie} uitgebracht`};
  const next = {
    ...current,
    releases:mergeReleases(releases, [release]),
    releasesUpdatedAt:Math.max(Number(current.releasesUpdatedAt) || 0, time),
  };
  saveState(next);
  const result = await push.sendToAll(releasePushPayload(release));
  return {release, result, state:next};
}

module.exports = {isReleaseMilestone, isGroteRelease, normReleases, mergeReleases, releasePushPayload, controleerReleaseBijStart};
