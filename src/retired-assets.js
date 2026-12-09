/* Files that used to be on the site, and what to show instead.

   Pages are fetched fresh on every visit, but a tab that was opened before a deploy still holds
   the old page, and it only asks for photos as the visitor scrolls to them (loading="lazy").
   If that photo has since been deleted, the visitor sees a broken image. So when a file under
   /assets/ is renamed or removed, add a line here pointing the old address at the file that
   replaced it. The Worker serves the replacement in its place.

   Never reuse an old name for a different picture: /assets/* is cached for a year, so phones
   that saw the old file keep it. `npm run check` fails if a target is missing or a retired name
   comes back. */

export const RETIRED_ASSETS = {
  // Dec 2026: Mum-to-be and Gentleman's photos re-cut as full frames (PR 17)
  '/assets/photos/mum-to-be-massage.webp': '/assets/photos/pregnancy-massage.webp',
  '/assets/photos/mum-to-be-massage-sm.webp': '/assets/photos/pregnancy-massage-sm.webp',
  '/assets/photos/gentlemans-back-massage.webp': '/assets/photos/gentlemans-massage.webp',
  '/assets/photos/gentlemans-back-massage-sm.webp': '/assets/photos/gentlemans-massage-sm.webp',

  // Dec 2026: stand-ins replaced by the owners' Canva photos (PR 16), slot for slot
  '/assets/photos/hero-bath-window.webp': '/assets/photos/hero-treatment-room.webp',
  '/assets/photos/hero-bath-window-sm.webp': '/assets/photos/hero-treatment-room-sm.webp',
  '/assets/photos/space-courtyard-pool.webp': '/assets/photos/visit-lounge.webp',
  '/assets/photos/space-courtyard-pool-sm.webp': '/assets/photos/visit-lounge-sm.webp',
  '/assets/photos/hands-soft.webp': '/assets/photos/hands-feet-orchid.webp',
  '/assets/photos/hands-soft-sm.webp': '/assets/photos/hands-feet-orchid-sm.webp',
  '/assets/photos/space-stone-bath.webp': '/assets/photos/signature-ritual-tray.webp',
  '/assets/photos/space-stone-bath-sm.webp': '/assets/photos/signature-ritual-tray-sm.webp',
  '/assets/photos/body-hot-stones.webp': '/assets/photos/sauna-sage-towel.webp',
  '/assets/photos/body-hot-stones-sm.webp': '/assets/photos/sauna-sage-towel-sm.webp',
  '/assets/photos/sauna.webp': '/assets/photos/gentlemans-massage.webp',
  '/assets/photos/sauna-sm.webp': '/assets/photos/gentlemans-massage-sm.webp',

  // Background textures moved from SVG to WebP
  '/assets/textures/forest-shadow.svg': '/assets/textures/forest-shadow.webp',
  '/assets/textures/ivory-leaf-shadow.svg': '/assets/textures/ivory-leaf-shadow.webp',
  '/assets/textures/ivory-paper.svg': '/assets/textures/ivory-paper.webp',
  '/assets/textures/sage-marble.svg': '/assets/textures/sage-marble.webp',
};
