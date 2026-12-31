export const ana = { userId: "ana", name: "Ana" };
export const sam = { userId: "sam", name: "Sam" };
const company = (name: string, owner: typeof ana | null) => ({
  id: name,
  name,
  website: null,
  domain: `${name.toLowerCase()}.example`,
  about: null,
  relationship: "prospect" as const,
  owner,
  labels: [],
  mainContact: null,
  contactCount: 0,
  dealCount: 0,
  lastContact: null,
  fields: {},
});
export const companies = [company("Northstar", ana), company("Harbor", sam), company("Pier", null)];

export const ren = { id: "ren", name: "Ren Ito" };
