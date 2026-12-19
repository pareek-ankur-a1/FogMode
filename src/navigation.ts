export const steps = ['route','first','connection','overview'] as const
export type Page = typeof steps[number] | 'saved' | 'simulator'
export function currentPage():Page {
  const page = location.hash.slice(2) as Page
  return page==='saved' || page==='simulator' || steps.some(s=>s===page) ? page : 'route'
}
export function go(page:Page) { location.hash = '/'+page }
export function day(ms:number) {
  return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',weekday:'short',timeZone:'Europe/Helsinki'}).format(ms)
}
