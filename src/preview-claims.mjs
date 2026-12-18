import { canonicalJsonString, sanitizeBoxName, sha256Hex } from "./core/primitives.mjs";

const SLASH = String.fromCharCode(47);

export const PREVIEW_CLAIM_KINDS = Object.freeze([
  "route_is",
  "animations_settled",
  "no_horizontal_overflow",
  "text_present",
  "selector_exists",
  "min_touch_target",
  "zero_console_errors",
  "zero_duplicate_fetches",
  "ram_clean",
  "title_contains",
  "scrollable_container",
]);

export const BRANCH_LIFECYCLE_STATES = Object.freeze(["building", "ready_for_human", "killed"]);

function normalizePath(raw) {
  const s = String(raw || "/").trim();
  if (!s) {
    return "/";
  }
  return s.startsWith("/") ? s : `/${s}`;
}

export function buildPreviewClaimsBridgeJs({ boxName = "default", owner = "", bridgeNonce = "" } = {}) {
  const safeBox = sanitizeBoxName(boxName);
  const safeOwner = String(owner || "").trim().replace(/^@+/, "").slice(0, 64);
  const safeNonce = String(bridgeNonce || "").slice(0, 64);
  return `(function(){
if(window.__SPORE_PREVIEW_AGENT__)return;
var _bridgeNonce=${JSON.stringify(safeNonce)};
var _previewBox=${JSON.stringify(safeBox)};
var _previewOwner=${JSON.stringify(safeOwner)};
var _origDefine=Object.defineProperty;
var _origFreeze=Object.freeze;
var _now=Date.now.bind(Date);
var pendingTransitions=0;
var inFlightFetches=0;
var consoleErrors=0;
var fetchCounts=Object.create(null);
var duplicateFetches=0;
var layoutShiftScore=0;
var lastMutationAt=_now();
var settledAtMs=_now();
var _execPending=Object.create(null);
var _execSeq=0;
window.addEventListener("message",function(ev){
var d=ev&&ev.data;
if(!d||d.type!=="spore:preview:exec:result"||!d.reqId)return;
var slot=_execPending[d.reqId];
if(!slot)return;
delete _execPending[d.reqId];
clearTimeout(slot.timer);
slot.resolve(new Response(JSON.stringify(d.body||{ok:false}),{status:Number(d.status||200),headers:{"content-type":"application/json"}}));
});
function _isPreviewExecUrl(rawUrl){
try{
var parsed=new URL(String(rawUrl||""),location.href);
return parsed.pathname==="/api/exec";
}catch(_){
return String(rawUrl||"").indexOf("/api/exec")===0;
}
}
function _relayPreviewExec(init){
var active=!navigator.userActivation||navigator.userActivation.isActive;
if(!active){
return Promise.resolve(new Response(JSON.stringify({ok:false,status:403,code:"GESTURE_REQUIRED",error:"Click a button to run a command in this preview."}),{status:403,headers:{"content-type":"application/json"}}));
}
var payload={};
try{payload=JSON.parse(String((init&&init.body)||"{}"));}catch(_){payload={};}
var cmd=typeof payload.cmd==="string"?payload.cmd:"";
var timeoutMs=typeof payload.timeoutMs==="number"?payload.timeoutMs:undefined;
if(window.parent&&window.parent!==window){
var reqId="px-"+(++_execSeq)+"-"+_now();
return new Promise(function(resolve){
var timer=setTimeout(function(){
delete _execPending[reqId];
resolve(new Response(JSON.stringify({ok:false,status:504,error:"Preview exec bridge timed out."}),{status:504,headers:{"content-type":"application/json"}}));
},35000);
_execPending[reqId]={resolve:resolve,timer:timer};
window.parent.postMessage({type:"spore:preview:exec",reqId:reqId,box:_previewBox,owner:_previewOwner,cmd:cmd,timeoutMs:timeoutMs},"*");
});
}
return origFetch("/api/preview/demo-exec",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({box:_previewBox,owner:_previewOwner,cmd:cmd,timeoutMs:timeoutMs})});
}
document.addEventListener("transitionrun",function(){pendingTransitions+=1;lastMutationAt=_now();},true);
document.addEventListener("transitionend",function(){pendingTransitions=Math.max(0,pendingTransitions-1);lastMutationAt=_now();},true);
document.addEventListener("transitioncancel",function(){pendingTransitions=Math.max(0,pendingTransitions-1);lastMutationAt=_now();},true);
var origErr=console.error;
console.error=function(){consoleErrors+=1;return origErr.apply(console,arguments);};
if(typeof window.fetch==="function"){
var origFetch=window.fetch.bind(window);
window.fetch=function(input,init){
var method=String((init&&init.method)||"GET").toUpperCase();
var url=typeof input==="string"?input:(input&&input.url)||"";
if(method==="GET"&&url){fetchCounts[url]=(fetchCounts[url]||0)+1;if(fetchCounts[url]>1)duplicateFetches+=1;}
inFlightFetches+=1;lastMutationAt=_now();
var reqPromise=(window.origin==="null"&&method==="POST"&&_isPreviewExecUrl(url))?_relayPreviewExec(init):origFetch(input,init);
return reqPromise.finally(function(){inFlightFetches=Math.max(0,inFlightFetches-1);lastMutationAt=_now();});
};
}
try{
var po=new PerformanceObserver(function(list){
var entries=list.getEntries();
for(var i=0;i<entries.length;i++){if(!entries[i].hadRecentInput)layoutShiftScore+=entries[i].value||0;}
});
po.observe({type:"layout-shift",buffered:true});
}catch(_){}
function activeAnimationCount(){
try{
if(typeof document.getAnimations!=="function")return 0;
return document.getAnimations().filter(function(a){return a.playState==="running";}).length;
}catch(_){return 0;}
}
function getNavigationState(){
var modals=[];
var nodes=document.querySelectorAll("[role='dialog'],dialog[open],[data-modal-open='true']");
for(var i=0;i<nodes.length;i++){modals.push(nodes[i].id||nodes[i].getAttribute("aria-label")||"dialog-"+i);}
return {
pathname:location.pathname||"/",
search:location.search||"",
hash:location.hash||"",
title:document.title||"",
historyDepth:history.length||1,
modals:modals,
focusedTag:document.activeElement?document.activeElement.tagName.toLowerCase():""
};
}
function getAnimationState(){
var running=activeAnimationCount();
var settled=running===0&&pendingTransitions===0&&inFlightFetches===0;
if(settled)settledAtMs=_now();
return {
activeAnimations:running,
pendingTransitions:pendingTransitions,
inFlightFetches:inFlightFetches,
layoutShiftScore:Math.round(layoutShiftScore*10000)/10000,
settled:settled,
settledAtMs:settledAtMs,
msSinceLastMutation:_now()-lastMutationAt
};
}
function measureTouchTargets(){
var minPx=9999;
var undersized=0;
var els=document.querySelectorAll("button,a,input,select,[role='button']");
for(var i=0;i<els.length;i++){
var r=els[i].getBoundingClientRect();
if(r.width===0||r.height===0)continue;
var side=Math.min(r.width,r.height);
if(side<minPx)minPx=side;
if(side<24)undersized+=1;
}
return {minTouchTargetPx:minPx===9999?44:Math.round(minPx),undersizedTargets:undersized};
}
function snapshot(){
var nav=getNavigationState();
var anim=getAnimationState();
var touch=measureTouchTargets();
var overflowPx=Math.max(0,Math.round((document.documentElement.scrollWidth||0)-(document.documentElement.clientWidth||0)));
return {
box:${JSON.stringify(safeBox)},
bridgeNonce:_bridgeNonce,
navigation:nav,
animation:anim,
layout:{horizontalOverflowPx:overflowPx,minTouchTargetPx:touch.minTouchTargetPx,undersizedTargets:touch.undersizedTargets},
diagnostics:{consoleErrors:consoleErrors,duplicateFetches:duplicateFetches},
text:(document.body&&document.body.innerText||"").slice(0,8192),
ramClean:true,
ramFrozen:false
};
}
function waitSettled(opts){
var timeoutMs=Math.min(10000,Math.max(50,Number(opts&&opts.timeoutMs||2000)));
var quietMs=Math.min(1000,Math.max(16,Number(opts&&opts.quietMs||48)));
var t0=_now();
return new Promise(function(resolve){
function poll(){
var a=getAnimationState();
if(a.settled&&(_now()-lastMutationAt>=quietMs||_now()-t0>=quietMs)){
resolve({ok:true,waitedMs:_now()-t0,animation:a,bridgeNonce:_bridgeNonce});
return;
}
if(_now()-t0>=timeoutMs){
resolve({ok:false,timedOut:true,waitedMs:_now()-t0,animation:a,bridgeNonce:_bridgeNonce});
return;
}
requestAnimationFrame(poll);
}
requestAnimationFrame(poll);
});
}
function evaluateClaims(claims){
var snap=snapshot();
var list=Array.isArray(claims)?claims:[];
var results=[];
var allPassed=true;
for(var i=0;i<list.length;i++){
var c=list[i]||{};
var ok=false;
var actual="";
if(c.kind==="route_is"){var h=snap.navigation.hash?snap.navigation.hash.replace(/^#/,""):"";actual=h||snap.navigation.pathname;ok=snap.navigation.pathname===String(c.route||"/")||(Boolean(h)&&h===String(c.route||"/"));}
else if(c.kind==="animations_settled"){actual=String(snap.animation.settled);ok=snap.animation.settled===true;}
else if(c.kind==="no_horizontal_overflow"){actual=snap.layout.horizontalOverflowPx+"px";ok=snap.layout.horizontalOverflowPx<=Number(c.maxPx||1);}
else if(c.kind==="text_present"){actual=snap.text.includes(String(c.text||""))?"found":"missing";ok=actual==="found";}
else if(c.kind==="selector_exists"){actual=document.querySelector(String(c.selector||""))?"found":"missing";ok=actual==="found";}
else if(c.kind==="min_touch_target"){var minReq=Number(c.minPx||24);actual=snap.layout.minTouchTargetPx+"px";ok=snap.layout.minTouchTargetPx>=minReq;}
else if(c.kind==="zero_console_errors"){actual=String(snap.diagnostics.consoleErrors);ok=snap.diagnostics.consoleErrors===0;}
else if(c.kind==="zero_duplicate_fetches"){actual=String(snap.diagnostics.duplicateFetches);ok=snap.diagnostics.duplicateFetches===0;}
else if(c.kind==="title_contains"){actual=snap.navigation.title;ok=snap.navigation.title.includes(String(c.text||""));}
else if(c.kind==="ram_clean"){actual=String(snap.ramClean&&!snap.ramFrozen);ok=snap.ramClean===true&&!snap.ramFrozen;}
else if(c.kind==="scrollable_container"){var sel=String(c.selector||"");var el=sel?document.querySelector(sel):null;var axis=String(c.axis||"y");if(!el){actual="missing:"+sel;ok=false;}else{var st=getComputedStyle(el);var maxY=Math.max(0,el.scrollHeight-el.clientHeight);var maxX=Math.max(0,el.scrollWidth-el.clientWidth);var canY=maxY>0&&(st.overflowY==="auto"||st.overflowY==="scroll");var canX=maxX>0&&(st.overflowX==="auto"||st.overflowX==="scroll");var prevTop=el.scrollTop;var movedY=0;if(canY){el.scrollTop=Math.min(maxY,prevTop+Math.max(1,Number(c.minScrollDeltaPx||1)));movedY=el.scrollTop-prevTop;el.scrollTop=prevTop;}actual="maxY="+maxY+",maxX="+maxX+",movedY="+movedY;ok=axis==="x"?canX:(axis==="both"?canY&&canX&&movedY>0:canY&&movedY>0);}}
if(!ok)allPassed=false;
results.push({index:i,kind:String(c.kind||"unknown"),ok:ok,actual:actual});
}
return {ok:allPassed,passed:results.filter(function(r){return r.ok;}).length,total:results.length,bridgeNonce:_bridgeNonce,snapshot:snap,results:results};
}
var api=_origFreeze({
version:"spore-preview-agent-v2",
box:${JSON.stringify(safeBox)},
bridgeNonce:_bridgeNonce,
getNavigationState:getNavigationState,
getAnimationState:getAnimationState,
waitSettled:waitSettled,
snapshot:snapshot,
evaluateClaims:evaluateClaims
});
_origDefine(window,"__SPORE_PREVIEW_AGENT__",{value:api,writable:false,configurable:false,enumerable:false});
window.addEventListener("message",function(ev){
if(!ev.data||ev.data.type!=="spore:preview-agent:query")return;
var reply=ev.data.claims?evaluateClaims(ev.data.claims):snapshot();
if(ev.source&&typeof ev.source.postMessage==="function"){
ev.source.postMessage({type:"spore:preview-agent:reply",requestId:ev.data.requestId||null,bridgeNonce:_bridgeNonce,payload:reply},"*");
}
});
})();`;
}

export function injectPreviewClaimsBridge(html, { boxName = "default", owner = "", bridgeNonce = "" } = {}) {
  const source = String(html || "");
  if (source.includes("data-spore-preview-claims")) {
    return source;
  }
  const tag = `<script data-spore-preview-claims="1">${buildPreviewClaimsBridgeJs({ boxName, owner, bridgeNonce })}<${SLASH}script>`;
  const headMatch = source.match(/<head(?:\s[^>]*)?>/i);
  if (headMatch && headMatch.index !== undefined) {
    const insertAt = headMatch.index + headMatch[0].length;
    return `${source.slice(0, insertAt)}${tag}${source.slice(insertAt)}`;
  }
  const htmlMatch = source.match(/<html(?:\s[^>]*)?>/i);
  if (htmlMatch && htmlMatch.index !== undefined) {
    const insertAt = htmlMatch.index + htmlMatch[0].length;
    return `${source.slice(0, insertAt)}${tag}${source.slice(insertAt)}`;
  }
  return `${tag}${source}`;
}

export function buildStaticPreviewSnapshot({ html = "", route = "/", boxName = "default", ramClean = true, ramFrozen = false } = {}) {
  const source = String(html || "");
  const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim() : "";
  const stripped = source
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(source);
  return {
    box: sanitizeBoxName(boxName),
    navigation: {
      pathname: normalizePath(route),
      search: "",
      hash: "",
      title,
      historyDepth: 1,
      modals: [],
      focusedTag: "",
    },
    animation: {
      activeAnimations: 0,
      pendingTransitions: 0,
      inFlightFetches: 0,
      layoutShiftScore: 0,
      settled: true,
      settledAtMs: Date.now(),
      msSinceLastMutation: 100,
    },
    layout: {
      horizontalOverflowPx: hasViewportMeta ? 0 : 12,
      minTouchTargetPx: 30,
      undersizedTargets: 0,
    },
    diagnostics: {
      consoleErrors: 0,
      duplicateFetches: 0,
    },
    text: stripped,
    html: source,
    ramClean: Boolean(ramClean),
    ramFrozen: Boolean(ramFrozen),
  };
}

function stripNonDomHtml(rawHtml) {
  return String(rawHtml || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
}

function escapeRegExp(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function matchStaticSelector(rawHtml, selector) {
  const cleanHtml = stripNonDomHtml(rawHtml);
  if (!selector) {
    return false;
  }
  if (selector.startsWith("#")) {
    const idVal = selector.slice(1);
    if (!idVal) {
      return false;
    }
    const idRe = new RegExp(`\\bid\\s*=\\s*(?:"${escapeRegExp(idVal)}"|'${escapeRegExp(idVal)}')`, "i");
    return idRe.test(cleanHtml);
  }
  if (selector.startsWith(".")) {
    const clsVal = selector.slice(1);
    if (!clsVal) {
      return false;
    }
    const classAttrRe = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    let m;
    while ((m = classAttrRe.exec(cleanHtml)) !== null) {
      const tokens = String(m[1] || m[2] || "").split(/\s+/);
      if (tokens.includes(clsVal)) {
        return true;
      }
    }
    return false;
  }
  if (/^[a-z][a-z0-9-]*$/i.test(selector)) {
    const tagRe = new RegExp(`<${escapeRegExp(selector)}(?:\\s|>|/)`, "i");
    return tagRe.test(cleanHtml);
  }
  return false;
}

export async function evaluatePreviewClaims(claims, snapshot, opts = {}) {
  const t0 = performance.now();
  const list = Array.isArray(claims) ? claims : [];
  const snap = snapshot && typeof snapshot === "object" ? snapshot : buildStaticPreviewSnapshot({});
  const requireSettled = opts.requireSettled !== false;
  const requireRamClean = opts.requireRamClean !== false;
  const hostRamStatus = opts.hostRamStatus && typeof opts.hostRamStatus === "object" ? opts.hostRamStatus : null;
  const expectedBridgeNonce = typeof opts.expectedBridgeNonce === "string" && opts.expectedBridgeNonce ? opts.expectedBridgeNonce : null;

  const nav = snap.navigation || {};
  const anim = snap.animation || {};
  const layout = snap.layout || {};
  const diag = snap.diagnostics || {};
  const text = String(snap.text || "");
  const rawHtml = String(snap.html || "");
  const ramClean = hostRamStatus ? hostRamStatus.ramClean !== false : snap.ramClean !== false;
  const ramFrozen = hostRamStatus ? hostRamStatus.ramFrozen === true : snap.ramFrozen === true;
  const settled = anim.settled === true && Number(anim.activeAnimations || 0) === 0 && Number(anim.pendingTransitions || 0) === 0 && Number(anim.inFlightFetches || 0) === 0;

  const results = [];
  const contradictions = [];

  if (expectedBridgeNonce && String(snap.bridgeNonce || "") !== expectedBridgeNonce) {
    contradictions.push({
      index: -3,
      kind: "gate_bridge_nonce_mismatch",
      ok: false,
      claimed: `bridgeNonce=${expectedBridgeNonce}`,
      actual: `bridgeNonce=${String(snap.bridgeNonce || "")}`,
    });
  }

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") {
      const rec = {
        index: i,
        kind: "invalid",
        ok: false,
        claimed: String(raw),
        actual: "claim must be an object with a string kind",
      };
      results.push(rec);
      contradictions.push(rec);
      continue;
    }

    const kind = raw.kind;
    let ok;
    let claimed;
    let actual;

    if (kind === "route_is") {
      const expectedRoute = normalizePath(raw.route || "/");
      const actualRoute = normalizePath(nav.pathname || "/");
      const actualHash = String(nav.hash || "").replace(/^#/, "").trim();
      claimed = `route=${expectedRoute}`;
      actual = actualHash ? `${actualRoute}#${actualHash}` : actualRoute;
      ok = actualRoute === expectedRoute || (actualHash.length > 0 && normalizePath(actualHash) === expectedRoute);
    } else if (kind === "animations_settled") {
      claimed = "animations_settled=true";
      actual = `settled=${settled} active=${Number(anim.activeAnimations || 0)} transitions=${Number(anim.pendingTransitions || 0)} fetches=${Number(anim.inFlightFetches || 0)}`;
      ok = settled;
    } else if (kind === "no_horizontal_overflow") {
      const maxPx = Math.max(0, Number(raw.maxPx ?? 1));
      const overflowPx = Number(layout.horizontalOverflowPx ?? 0);
      claimed = `overflow<=${maxPx}px`;
      actual = `${overflowPx}px`;
      ok = overflowPx <= maxPx;
    } else if (kind === "text_present") {
      const needle = String(raw.text || "");
      claimed = `text_contains(${needle})`;
      ok = needle.length > 0 && text.includes(needle);
      actual = ok ? "present" : "missing";
    } else if (kind === "selector_exists") {
      const selector = String(raw.selector || "").trim();
      claimed = `selector(${selector})`;
      ok = matchStaticSelector(rawHtml, selector);
      actual = ok ? "found" : "missing";
    } else if (kind === "min_touch_target") {
      const minPx = Math.max(1, Number(raw.minPx ?? 24));
      const actualMin = Number(layout.minTouchTargetPx ?? 0);
      claimed = `min_touch_target>=${minPx}px`;
      actual = `${actualMin}px`;
      ok = actualMin >= minPx;
    } else if (kind === "zero_console_errors") {
      const count = Number(diag.consoleErrors ?? 0);
      claimed = "console_errors=0";
      actual = `console_errors=${count}`;
      ok = count === 0;
    } else if (kind === "zero_duplicate_fetches") {
      const count = Number(diag.duplicateFetches ?? 0);
      claimed = "duplicate_fetches=0";
      actual = `duplicate_fetches=${count}`;
      ok = count === 0;
    } else if (kind === "title_contains") {
      const needle = String(raw.text || "");
      const title = String(nav.title || "");
      claimed = `title_contains(${needle})`;
      actual = title;
      ok = needle.length > 0 && title.includes(needle);
    } else if (kind === "ram_clean") {
      claimed = "ram_clean=true";
      actual = `ramClean=${ramClean} ramFrozen=${ramFrozen}`;
      ok = ramClean && !ramFrozen;
    } else if (kind === "scrollable_container") {
      const selector = String(raw.selector || "").trim();
      const axis = String(raw.axis || "y").trim().toLowerCase();
      const minDelta = Math.max(1, Number(raw.minScrollDeltaPx ?? 1));
      const checksMap = layout.scrollChecks && typeof layout.scrollChecks === "object" ? layout.scrollChecks : {};
      const entry = selector ? checksMap[selector] : null;
      claimed = `scrollable(${selector},axis=${axis},minDelta>=${minDelta}px)`;
      if (!entry || entry.found !== true) {
        actual = `missing:${selector}`;
        ok = false;
      } else {
        const overflowY = String(entry.overflowY || "");
        const overflowX = String(entry.overflowX || "");
        const maxY = Number(entry.maxScrollY ?? Math.max(0, Number(entry.scrollHeight || 0) - Number(entry.clientHeight || 0)));
        const maxX = Number(entry.maxScrollX ?? Math.max(0, Number(entry.scrollWidth || 0) - Number(entry.clientWidth || 0)));
        const movedY = Number(entry.wheelMovedY ?? maxY);
        const movedX = Number(entry.wheelMovedX ?? maxX);
        const okY = maxY > 0 && (overflowY === "auto" || overflowY === "scroll") && movedY >= Math.min(minDelta, maxY);
        const okX = maxX > 0 && (overflowX === "auto" || overflowX === "scroll") && movedX >= Math.min(minDelta, maxX);
        ok = axis === "x" ? okX : axis === "both" ? okY && okX : okY;
        actual = `maxY=${maxY}px(moved=${movedY}px,${overflowY}),maxX=${maxX}px(moved=${movedX}px,${overflowX})`;
      }
    } else {
      claimed = `unknown_kind(${kind})`;
      actual = "unsupported_claim_kind";
      ok = false;
    }

    const rec = { index: i, kind, ok, claimed, actual };
    results.push(rec);
    if (!ok) {
      contradictions.push(rec);
    }
  }

  if (requireSettled && !settled) {
    contradictions.push({
      index: -1,
      kind: "gate_require_settled",
      ok: false,
      claimed: "animations_settled=true",
      actual: `settled=${settled}`,
    });
  }

  if (requireRamClean && (!ramClean || ramFrozen)) {
    contradictions.push({
      index: -2,
      kind: "gate_require_ram_clean",
      ok: false,
      claimed: "ram_clean=true",
      actual: `ramClean=${ramClean} ramFrozen=${ramFrozen}`,
    });
  }

  const allPassed = contradictions.length === 0 && list.length > 0;
  let gateState = "building";
  if (ramFrozen) {
    gateState = "killed";
  } else if (allPassed) {
    gateState = "ready_for_human";
  }

  const evaluatedMs = Math.round((performance.now() - t0) * 1000) / 1000;
  const receiptHash = await sha256Hex(
    canonicalJsonString({
      box: snap.box || "default",
      gateState,
      settled,
      ramClean,
      ramFrozen,
      passed: results.filter((r) => r.ok).length,
      total: results.length,
    })
  );

  return {
    ok: allPassed,
    gateState,
    settled,
    ramClean,
    ramFrozen,
    passed: results.filter((r) => r.ok).length,
    total: results.length,
    results,
    contradictions,
    evaluatedMs,
    receiptHash,
  };
}
