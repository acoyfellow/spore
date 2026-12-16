// Display handles can be renamed. Registry identity is the durable object,
// not the visible name; curated entries without a DO use a separate namespace.
function segment(value) {
  if (typeof value!=='string' || !/^[a-z0-9._-]+$/i.test(value)) {throw new TypeError('Invalid repository identity');}
  return value.toLowerCase();
}
export function socialKey(box) {
  if (box.doName) {return 'do:'+segment(box.doName);}
  return 'catalog:'+segment(box.ownerHandle)+'/'+segment(box.name);
}
