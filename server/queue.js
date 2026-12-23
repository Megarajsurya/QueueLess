export const SERVICES = {
  'student-services': {name:'Student Services', description:'Certificates, ID cards and general student queries.', category:'Campus', minutes:5, prefix:'ST'},
  'accounts': {name:'Accounts Office', description:'Fee payments, receipts and billing enquiries.', category:'Campus', minutes:8, prefix:'AC'},
  'health-centre': {name:'Health Centre', description:'Routine visits and clinic registration.', category:'Health', minutes:10, prefix:'HC'},
  'it-support': {name:'IT Support', description:'Connectivity, account and device assistance.', category:'Support', minutes:7, prefix:'IT'}
};
export const ACTIVE = ['waiting','serving'];
export function estimateWait(ahead, minutes, serving = false) {
  return Math.max(0, (ahead + (serving ? 1 : 0)) * minutes);
}
export function formatToken(service, number) {
  return SERVICES[service].prefix + '-' + String(number).padStart(3, '0');
}
export function serviceSummary(service, tickets) {
  const config = SERVICES[service];
  const waiting = tickets.filter(t => t.status === 'waiting').length;
  const serving = tickets.find(t => t.status === 'serving');
  return {id:service,...config,waiting,serving:serving?.code || null,estimatedWait:estimateWait(waiting, config.minutes, Boolean(serving))};
}
