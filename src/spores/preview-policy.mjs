// Enforce an opaque document origin on direct navigations as well as embeds.
// Include non-HTML documents (e.g. SVG) and preserve stricter guest policies.
export function isolatePreview(response) {
  if (response.status === 101) {return response;}
  const headers = new Headers(response.headers);
  headers.append('Content-Security-Policy','sandbox allow-scripts allow-forms');
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Cache-Control','private, no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
