import { sb } from './sb.js';

// home_sections.dart: the custom sections set in SheAdmin > Home Style
// Settings for the Groups home ('groups') or the Bookshelf home
// ('bookshelf'), enabled ones in display order. Each shows above the built-in
// section named by its anchor ('end': at the bottom). Errors give no
// sections: the built-in ones still show.
export async function loadHomeSections(home) {
  const { data, error } = await sb.from('home_sections')
    .select('id,style,title,anchor,position,background_url,card_title,home_section_items(target_id,position,subtitle,background_url)')
    .eq('home', home).eq('enabled', true).order('position', { ascending: true });
  if (error || !Array.isArray(data)) return [];
  return data.map(r => ({
    id: String(r.id), style: String(r.style), title: r.title || '', anchor: String(r.anchor),
    backgroundUrl: r.background_url || '', cardTitle: r.card_title || '',
    items: [...(r.home_section_items || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
      .map(i => ({ targetId: String(i.target_id), subtitle: i.subtitle || '', backgroundUrl: i.background_url || '' })),
  }));
}

export const sectionsAbove = (all, anchor) => all.filter(s => s.anchor === anchor);
