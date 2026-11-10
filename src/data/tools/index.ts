/** Healthcare Pest Tools (free printable one-page tools), in display order. slug = page path under /tools/ and /es/tools/;
 * json = src/data/tools/<slug>.json ({ en, es? }), generated from falcon-brain outreach/kits/K4-healthcare/parts (do not hand-edit here).
 * {{id}} tags in the text mark a sourced sentence; labels.json gives the short source label shown after it.
 * file = PDF base name under public/downloads/tools/ (kit.json "files"). */
export const TOOLS = [
  { slug: 'survey-index', file: 'Survey_Day_Pest_Record_Index' },
  { slug: 'i-saw-a-pest', file: 'Healthcare_I_Saw_A_Pest' },
  { slug: 'sighting-log', file: 'Healthcare_Pest_Sighting_Log' },
  { slug: 'questions', file: 'Healthcare_Questions_For_Any_Pest_Company' },
  { slug: 'photo-id', file: 'Healthcare_Same_Day_Photo_ID' }
] as const;
export const ALL_FILE = 'Healthcare_Pest_Tools';
export type ToolSlug = (typeof TOOLS)[number]['slug'];
