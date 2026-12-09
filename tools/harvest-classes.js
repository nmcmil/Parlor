/* Dev only (PARLOR_PROBE): lists Discord class names for skin-src/classes.json. Copy as probe.js into the dev skin dir; P = prefixes. */
async (S) => { const P = ["active_", "appIconSelectionContainer_", "baseControlItem_", "clickable_", "container_Gl6U0S", "contentContainer_", "emojiButton_", "group_oJuRbG", "guildSeparator_", "iconAndTextContainer_", "iconLive_", "item_xyJHva", "mobileNavigationOpen_", "modeConnected_", "profileCustomizationTab_", "rtcConnectionStatus_", "singleUserRoot_", "slider_", "speaking", "subnavContainer_", "subnav_", "themeSelectionContainer_", "topic", "topic_", "voiceUser_"]; const toks = new Set();
  document.querySelectorAll('*').forEach(e => e.classList.forEach(c => toks.add(c)));
  const addSel = t => { for (const m of t.matchAll(/\.([A-Za-z][\w-]*_[A-Za-z0-9-]{6})/g)) toks.add(m[1]); };
  for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) addSel(r.cssText); } catch (e) {} }
  const urls = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(u => /\.(css|js)(\?|$)/.test(u) && u.includes('discord')))];
  let fetched = 0; for (const u of urls) { try { const t = await (await fetch(u, { cache: 'force-cache' })).text(); fetched++; addSel(t); for (const m of t.matchAll(/"([A-Za-z][\w]*_[A-Za-z0-9-]{6})"/g)) toks.add(m[1]); } catch (e) {} }
  const out = { urls: urls.length, fetched, total: toks.size, map: {} };
  for (const p of P) out.map[p] = [...toks].filter(t => t.includes(p)).sort();
  return out; }