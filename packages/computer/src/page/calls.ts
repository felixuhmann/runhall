/**
 * What the server asks the script in a page. These run there too, so they must not use anything from
 * outside. `id` is the one that the script got.
 */

export const askWasPassword = (element: Element, id: string) =>
  window[`fields_${id}`]?.wasPassword(element) ?? element.getAttribute("type") === "password";

export const flushFieldsOf = (id: string) => window[`fields_${id}`]?.flush();
