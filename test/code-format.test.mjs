import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatSourceForReadability } from "../site/src/spores/code-format.ts";

describe("formatSourceForReadability", () => {
  it("formats compact JSON and NDJSON with 2-space indentation", () => {
    const jsonRes = formatSourceForReadability("pkg.json", '{"a":1,"b":[2,3]}');
    assert.equal(jsonRes.kind, "json");
    assert.equal(jsonRes.changed, true);
    assert.equal(jsonRes.text, '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}\n');

    const ndjsonRes = formatSourceForReadability("sample.ndjson", '{"id":1,"ok":true}\n{"id":2,"ok":false}\n');
    assert.equal(ndjsonRes.kind, "ndjson");
    assert.equal(ndjsonRes.changed, true);
    assert.equal(
      ndjsonRes.text,
      '{\n  "id": 1,\n  "ok": true\n}\n\n{\n  "id": 2,\n  "ok": false\n}\n'
    );
  });

  it("formats minified HTML, CSS, and JS into readable indented lines", () => {
    const htmlRes = formatSourceForReadability("index.html", "<div><h1>Hi</h1><p>World</p></div>");
    assert.equal(htmlRes.kind, "html");
    assert.equal(htmlRes.changed, true);
    assert.equal(htmlRes.text, "<div>\n  <h1>\n    Hi\n  </h1>\n  <p>\n    World\n  </p>\n</div>\n");

    const cssRes = formatSourceForReadability("app.css", "body{margin:0;color:#fff;}main{padding:8px;}");
    assert.equal(cssRes.kind, "css");
    assert.equal(cssRes.changed, true);
    assert.equal(cssRes.text, "body {\n  margin:0;\n  color:#fff;\n}\n\nmain {\n  padding:8px;\n}\n");

    const denseJs =
      "export function demo(items){const out=[];for(let i=0;i<items.length;i++){if(items[i]>0){out.push(items[i]*2);}}return out.join(',');}export const answer=demo([1,2,3,4,5,6,7,8,9]);";
    const jsRes = formatSourceForReadability("app.mjs", denseJs);
    assert.equal(jsRes.kind, "code");
    assert.equal(jsRes.changed, true);
    assert.ok(jsRes.text.split("\n").length >= 8);
  });
});
