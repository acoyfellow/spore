import assert from "node:assert/strict";

export function ssrBody(html) {
  const root = html.indexOf('<div id="root">');
  assert.ok(root >= 0,'missing root');
  const a = html.indexOf('<script id="spore-boot"',root);
  const b = html.indexOf('<script id="spore-ssr-state"',root);
  assert.ok(b > root,'missing serialized SSR state');
  const end = html.lastIndexOf('</div>',a < 0 ? b : Math.min(a,b));
  assert.ok(end>root,'missing root closing tag');
  return html.slice(root+'<div id="root">'.length,end);
}
