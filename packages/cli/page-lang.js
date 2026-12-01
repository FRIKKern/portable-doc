// A standalone page's lang and dir from the doc's meta, read as @portable-doc/react's rootAttrs reads them:
// a lang that is not a language tag, or a dir other than ltr, rtl or auto, is left out.
// portable-doc render --standalone and the MCP server's standalone render both use it.
export const pageLang = (doc) => {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {};
  const { lang, dir } = meta;
  return { ...(typeof lang === 'string' && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(lang) ? { lang } : {}), ...(['ltr', 'rtl', 'auto'].includes(dir) ? { dir } : {}) };
};
