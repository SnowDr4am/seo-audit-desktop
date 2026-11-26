/**
 * When canonicals fold a whole template into one page. One card pointing its canonical at
 * another is a local choice; the same canonical on every card of a template tells the engine
 * the template has one page, and every other page of it drops out of the index together.
 */
export const canonicalCollapsePolicy = {
  /** Pages of one template pointing at one target that make it a template-wide collapse. */
  minPages: 5,
  /** …or this share of the template's pages, when the template is big enough to have a share. */
  minShare: 0.5,
  minTemplatePages: 3,
};
