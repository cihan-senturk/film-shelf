/**
 * Sample library and stand-in catalog.
 *
 * Without a configured API (see config.js), search runs against this small fictional catalog.
 * A first-time visitor gets a few sample books on the shelves either way.
 * Posters are drawn with CSS from a motif + palette (see shelf/poster.js).
 */

/** Spine templates and their i18n keys live in shelf/spine.js; this is just the order shown in the editor. */
export const TEMPLATES = ['plain', 'bands', 'leather', 'label'];
export const MOTIFS = ['sun', 'moon', 'lantern', 'frame', 'paper', 'grid', 'rings', 'stripes'];

/**
 * Stand-in for TMDB's images endpoint: derive three poster variants per film.
 * kind: 'original' (original-language title), 'localized' (title in the UI language), 'alternative'.
 */
export function posterSet(base){
  const k = MOTIFS.indexOf(base.m);
  return [
    { ...base, kind: 'original' },
    { ...base, kind: 'localized', m: MOTIFS[(k + 3) % 8], p1: base.p2, p2: base.p1 },
    { ...base, kind: 'alternative', m: MOTIFS[(k + 5) % 8], p1: '#0e0b09', p2: base.p1, pt: '#f3e7d0' },
  ];
}

const FILMS = [
  { id: -1, title: 'Sessiz Liman', originalTitle: 'The Quiet Harbor', year: 2019, runtime: 118, cast: ['Elena Varga', 'Tomas Reyes', 'Ada Lind'],
    genres: [{ id: 18, name: 'Dram' }, { id: 9648, name: 'Gizem' }], directors: ['Mara Ellison'], countries: ['NO'], originalLanguage: 'en', tmdbRating: 7.4, tmdbVotes: 337,
    poster: { m: 'sun', p1: '#0e2433', p2: '#c9774a', p3: '#f3d9a8' } },
  { id: -2, title: 'Son Fener', originalTitle: 'The Last Lantern', year: 2015, runtime: 96, cast: ['Mira Holt', 'Jonah Brecht'],
    genres: [{ id: 53, name: 'Gerilim' }, { id: 18, name: 'Dram' }], directors: ['Owen Pratt'], countries: ['GB'], originalLanguage: 'en', tmdbRating: 6.8, tmdbVotes: 374,
    poster: { m: 'lantern', p1: '#1a0f0a', p2: '#3a1d12', p3: '#f0b35a' } },
  { id: -3, title: 'Kuzey Işıklarının Altında', originalTitle: 'Under the Northern Lights', year: 2021, runtime: 142, cast: ['Sigrid Aune', 'Luka Moretti', 'Iris Kaplan'],
    genres: [{ id: 18, name: 'Dram' }, { id: 10749, name: 'Romantik' }], directors: ['Kenji Arakawa'], countries: ['NO', 'IT'], originalLanguage: 'en', tmdbRating: 8.1, tmdbVotes: 411,
    poster: { m: 'moon', p1: '#06131a', p2: '#134a45', p3: '#9ff0d0' } },
  { id: -4, title: 'Kırmızı Oda', originalTitle: 'La Chambre Rouge', year: 2008, runtime: 104, cast: ['Camille Arnaud', 'Victor Lenz'],
    genres: [{ id: 9648, name: 'Gizem' }, { id: 53, name: 'Gerilim' }], directors: ['Lucien Marchetti'], countries: ['FR'], originalLanguage: 'fr', tmdbRating: 7.0, tmdbVotes: 448,
    poster: { m: 'frame', p1: '#3d0a0d', p2: '#7a1218', p3: '#e8c9a0' } },
  { id: -5, title: 'Kağıt Aylar', originalTitle: 'Paper Moons', year: 2012, runtime: 88, cast: ['Nora Wells', 'Ben Ashby'],
    genres: [{ id: 35, name: 'Komedi' }, { id: 10749, name: 'Romantik' }], directors: ['Owen Pratt'], countries: ['US'], originalLanguage: 'en', tmdbRating: 6.2, tmdbVotes: 485,
    poster: { m: 'paper', p1: '#ece0c6', p2: '#cdb68c', p3: '#2c3e50', pt: '#2a2420' } },
  { id: -6, title: 'Cam Bahçe', originalTitle: 'The Glass Orchard', year: 2018, runtime: 165, cast: ['Hana Sato', 'Oliver Grant', 'Leyla Demir', 'Sigrid Aune'],
    genres: [{ id: 878, name: 'Bilim-Kurgu' }, { id: 18, name: 'Dram' }], directors: ['Kenji Arakawa'], countries: ['JP', 'US'], originalLanguage: 'en', tmdbRating: 7.9, tmdbVotes: 522,
    poster: { m: 'grid', p1: '#14132a', p2: '#3b3870', p3: '#c9e4ff' } },
  { id: -7, title: 'Satürn’ün Yankıları', originalTitle: 'Echoes of Saturn', year: 2024, runtime: 152, cast: ['Daniel Okafor', 'Petra Novak', 'Elena Varga'],
    genres: [{ id: 878, name: 'Bilim-Kurgu' }, { id: 9648, name: 'Gizem' }], directors: ['Mara Ellison'], countries: ['GB'], originalLanguage: 'en', tmdbRating: 7.2, tmdbVotes: 559,
    poster: { m: 'rings', p1: '#0b0a10', p2: '#2a2230', p3: '#e0b878' } },
  { id: -8, title: 'Sonsuz Ağustos', originalTitle: 'Eternal August', year: 2023, runtime: 131, cast: ['Lucía Ferrer', 'Sam Whitaker'],
    genres: [{ id: 10749, name: 'Romantik' }, { id: 18, name: 'Dram' }], directors: ['Inés Calvo'], countries: ['ES'], originalLanguage: 'en', tmdbRating: 6.6, tmdbVotes: 596,
    poster: { m: 'stripes', p1: '#e2a052', p2: '#c8662f', p3: '#fff1d6', pt: '#2b160b' } },
  { id: -9, title: 'Ayna Ülkesi', originalTitle: 'Land of Mirrors', year: 2016, runtime: 124, cast: ['Aino Virtanen', 'Marco Bellini', 'Elena Varga'],
    genres: [{ id: 14, name: 'Fantastik' }, { id: 18, name: 'Dram' }], directors: ['Mara Ellison'], countries: ['FI', 'IT'], originalLanguage: 'en', tmdbRating: 7.7, tmdbVotes: 633,
    poster: { m: 'rings', p1: '#0d1220', p2: '#24324f', p3: '#b9c8e8' } },
  { id: -10, title: 'Kar Kuyusu', originalTitle: 'The Snow Well', year: 2020, runtime: 101, cast: ['Ilse Brandt', 'Kaito Mori'],
    genres: [{ id: 18, name: 'Dram' }], directors: ['Kenji Arakawa'], countries: ['DE', 'JP'], originalLanguage: 'en', tmdbRating: 7.3, tmdbVotes: 670,
    poster: { m: 'sun', p1: '#dfe7ee', p2: '#9fb3c4', p3: '#ffffff', pt: '#22303c' } },
  { id: -11, title: 'Tuz Yolundaki Son Kervanın Hikâyesi', originalTitle: 'The Tale of the Last Caravan on the Salt Road', year: 2017, runtime: 158, cast: ['Omar Haddad', 'Selin Aras'],
    genres: [{ id: 12, name: 'Macera' }, { id: 36, name: 'Tarih' }], directors: ['İlyas Demirel'], countries: ['TR', 'MA'], originalLanguage: 'en', tmdbRating: 7.8, tmdbVotes: 707,
    poster: { m: 'stripes', p1: '#e8c38a', p2: '#c99a5b', p3: '#fff4dc', pt: '#3a2512' } },
  { id: -12, title: 'Kobalt', originalTitle: 'Cobalt', year: 2014, runtime: 93, cast: ['Jules Marchand'],
    genres: [{ id: 53, name: 'Gerilim' }, { id: 80, name: 'Suç' }], directors: ['Lucien Marchetti'], countries: ['FR'], originalLanguage: 'en', tmdbRating: 6.4, tmdbVotes: 744,
    poster: { m: 'frame', p1: '#0c1730', p2: '#1d3566', p3: '#9fc0ff' } },
  { id: -13, title: 'Yarım Kalan Mektup', originalTitle: 'The Unfinished Letter', year: 2009, runtime: 109, cast: ['Clara Weiss', 'Elif Sancar'],
    genres: [{ id: 18, name: 'Dram' }, { id: 10749, name: 'Romantik' }], directors: ['İlyas Demirel'], countries: ['TR', 'DE'], originalLanguage: 'en', tmdbRating: 7.5, tmdbVotes: 781,
    poster: { m: 'paper', p1: '#f0e2cf', p2: '#d9bfa0', p3: '#7a2a4a', pt: '#2a1a20' } },
  { id: -14, title: 'Rüzgârın Kızı', originalTitle: 'Daughter of the Wind', year: 2022, runtime: 137, cast: ['Nia Okoye', 'Arvid Lund'],
    genres: [{ id: 12, name: 'Macera' }, { id: 10751, name: 'Aile' }], directors: ['Inés Calvo'], countries: ['NG', 'SE'], originalLanguage: 'en', tmdbRating: 7.0, tmdbVotes: 818,
    poster: { m: 'lantern', p1: '#0a1a16', p2: '#17352e', p3: '#9fe0b8' } },
  { id: -15, title: 'Sessiz Kuşlar Bahçesi', originalTitle: 'The Garden of Quiet Birds', year: 2019, runtime: 112, cast: ['Mei Lin', 'Paul Duval'],
    genres: [{ id: 18, name: 'Dram' }, { id: 10402, name: 'Müzik' }], directors: ['Mara Ellison'], countries: ['CN', 'FR'], originalLanguage: 'en', tmdbRating: 7.6, tmdbVotes: 855,
    poster: { m: 'grid', p1: '#10201a', p2: '#2c4a3a', p3: '#d8f0c8' } },
  { id: -16, title: 'Demir Perdeli Oda', originalTitle: 'The Iron-Curtained Room', year: 2005, runtime: 99, cast: ['Anton Petrov', 'Greta Hall'],
    genres: [{ id: 53, name: 'Gerilim' }, { id: 36, name: 'Tarih' }], directors: ['Owen Pratt'], countries: ['RU'], originalLanguage: 'en', tmdbRating: 6.9, tmdbVotes: 892,
    poster: { m: 'frame', p1: '#1b1b1d', p2: '#3a3a40', p3: '#c9c2b0' } },
  { id: -17, title: 'Ay Işığı Postası', originalTitle: 'Moonlight Post', year: 2021, runtime: 107, cast: ['Lena Fischer', 'Yusuf Karaca'],
    genres: [{ id: 10749, name: 'Romantik' }, { id: 35, name: 'Komedi' }], directors: ['İlyas Demirel'], countries: ['DE', 'TR'], originalLanguage: 'en', tmdbRating: 7.1, tmdbVotes: 929,
    poster: { m: 'moon', p1: '#0b1024', p2: '#2a2f5e', p3: '#e9e4ff' } },
  { id: -18, title: 'Bakır Vadi', originalTitle: 'Copper Valley', year: 2013, runtime: 145, cast: ['Rosa Delgado', 'Tom Becker'],
    genres: [{ id: 18, name: 'Dram' }, { id: 12, name: 'Macera' }], directors: ['Inés Calvo'], countries: ['MX', 'US'], originalLanguage: 'en', tmdbRating: 6.7, tmdbVotes: 966,
    poster: { m: 'sun', p1: '#2a140a', p2: '#a8552a', p3: '#ffd9a0' } },
  { id: -19, title: 'Son Vapur', originalTitle: 'The Last Ferry', year: 2018, runtime: 101, cast: ['Deniz Aksoy', 'Hugo Laurent'],
    genres: [{ id: 18, name: 'Dram' }], directors: ['İlyas Demirel'], countries: ['TR', 'FR'], originalLanguage: 'en', tmdbRating: 8.0, tmdbVotes: 1003,
    poster: { m: 'stripes', p1: '#1d3b52', p2: '#2a5675', p3: '#f4e9d8' } },
  { id: -20, title: 'Kırık Pusula', originalTitle: 'Broken Compass', year: 2011, runtime: 126, cast: ['Isak Holm', 'Ana Ribeiro'],
    genres: [{ id: 12, name: 'Macera' }, { id: 9648, name: 'Gizem' }], directors: ['Owen Pratt'], countries: ['SE', 'PT'], originalLanguage: 'en', tmdbRating: 6.5, tmdbVotes: 1040,
    poster: { m: 'rings', p1: '#16110c', p2: '#3b2c1e', p3: '#e4c08a' } },
];

/** Searchable catalog entries (TMDB stand-in). Negative ids never collide with TMDB ids. */
export const catalog = FILMS.map(f => ({ ...structuredClone(f), posters: posterSet(f.poster), source: 'sample' }));

/**
 * Books placed on the shelves on first launch.
 * seed.row: 0-based shelf row within the room (bay * 4 + shelf); seed.x: position in shelf units (0–1000),
 * '+' = right after the previous seeded book on that row, 'wall' = near the right wall.
 */
export const SAMPLE_BOOKS = [
  { id: -1, spineName: 'title', template: 'bands', color: '#24404f', seed: { year: 2026, row: 0, x: 0 },
    views: [{ date: '2026-11-02', rating: 17, note: 'Son yarım saati hâlâ aklımda. Liman sahnesindeki sessizlik, filmin bütün derdini tek bir planda anlatıyor.' }] },
  { id: -2, spineName: 'original', template: 'plain', color: '#6b2f22', seed: { year: 2026, row: 0, x: '+' },
    views: [{ date: '2026-11-05', rating: 14, note: 'Atmosferi harika ama finali biraz aceleye gelmiş.' }] },
  { id: -3, spineName: 'title', template: 'leather', color: '#1f3b33', seed: { year: 2026, row: 0, x: '+' },
    views: [{ date: '2026-11-09', rating: 19, note: 'Yılın en iyisi olabilir. Müzikleri ayrıca dinlemek için not al.' }] },
  { id: -4, spineName: 'title', template: 'label', color: '#8a1f24', seed: { year: 2026, row: 0, x: '+' },
    views: [{ date: '2026-11-12', rating: 15, note: 'Tek mekânda geçen bir film için şaşırtıcı derecede gergin.' }] },
  { id: -5, spineName: 'title', template: 'plain', color: '#d9c7a3', seed: { year: 2026, row: 4, x: 330 },
    views: [{ date: '2026-11-15', rating: 12, note: 'Tatlı ama unutulabilir. Bir pazar öğleden sonrası filmi.' }] },
  { id: -6, spineName: 'original', template: 'bands', color: '#2c2a4a', seed: { year: 2026, row: 4, x: '+' },
    views: [{ date: '2026-11-19', rating: 16, note: 'Uzun ama sıkmıyor. Görüntü yönetmenliği inanılmaz.' }] },
  { id: -7, spineName: 'original', template: 'label', color: '#3a3226', seed: { year: 2026, row: 8, x: 560 },
    views: [{ date: '2026-11-23', rating: 18, note: 'Bilim kurgu olarak değil, bir yalnızlık filmi olarak izledim.' }] },
  { id: -8, spineName: 'title', template: 'bands', color: '#b5672e', seed: { year: 2026, row: 1, x: 'wall' },
    views: [{ date: '2026-11-27', rating: 13, note: 'Yaz filmi olarak keyifli; ikinci yarısı tempo kaybediyor.' }] },
  /* Last year's room, so year-to-year navigation has something to show. */
  { id: -15, spineName: 'title', template: 'leather', seed: { year: 2025, row: 0, x: 0 },
    views: [{ date: '2025-03-08', rating: 16, note: 'Sakin, sabırlı bir film. Bahar akşamı için tam kıvamında.' }] },
  { id: -18, spineName: 'original', template: 'bands', seed: { year: 2025, row: 0, x: '+' },
    views: [{ date: '2025-07-21', rating: 13, note: 'Görüntüler çok güzel ama hikâye ikinci saatte dağılıyor.' }] },
  { id: -19, spineName: 'title', template: 'label', seed: { year: 2025, row: 5, x: 260 },
    views: [{ date: '2025-12-30', rating: 18, note: 'Yılı kapatmak için mükemmel bir seçimdi.' }] },
].map(b => ({ ...structuredClone(FILMS.find(f => f.id === b.id)), source: 'sample', ...b }));
