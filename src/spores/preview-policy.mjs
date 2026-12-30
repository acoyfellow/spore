export function isolatePreview(response, opts = {}) {
  if (response.status === 101) {return response;}
  const headers = new Headers(response.headers);
  headers.delete('X-Frame-Options');
  if (!opts.customDomain) {
    headers.append('Content-Security-Policy','sandbox allow-scripts allow-forms');
  }
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('Cross-Origin-Resource-Policy','cross-origin');
  headers.set('Cache-Control', opts.isPublic ? 'public, max-age=0, must-revalidate' : 'private, no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
