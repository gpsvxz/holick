import type { CardEdition } from '../types';

export interface StarterDeckPreset {
  id: string;
  display: string;
  name: string;
  edition: CardEdition;
  oshi: string;
  oshiOptions?: string[];
  mainDeck: Array<[string, number]>;
  cheerDeck: Array<[string, number]>;
}

/**
 * Official Starter Decks taken from Qrimpuff/hocg-deck-convert
 * Source: https://qrimpuff.github.io/hocg-deck-convert/ (src/sources/starter_decks.rs)
 */
export const HOCG_STARTER_DECKS: StarterDeckPreset[] = [
  {
    id: 'hSD01-001 JP',
    display: 'hSD01 - Start Deck「Tokino Sora & AZKi」(JP)',
    name: 'Start Deck「Tokino Sora & AZKi」',
    edition: 'JP',
    oshi: 'hSD01-001',
    oshiOptions: ['hSD01-001', 'hSD01-002'],
    mainDeck: [
      ['hSD01-003', 4], ['hSD01-004', 3], ['hSD01-005', 3], ['hSD01-006', 2], ['hSD01-007', 2],
      ['hSD01-008', 4], ['hSD01-009', 3], ['hSD01-010', 3], ['hSD01-011', 2], ['hSD01-012', 2],
      ['hSD01-013', 2], ['hSD01-014', 2], ['hSD01-015', 2], ['hSD01-016', 3], ['hSD01-017', 3],
      ['hSD01-018', 3], ['hSD01-019', 3], ['hSD01-020', 2], ['hSD01-021', 2],
    ],
    cheerDeck: [['hY01-001', 10], ['hY02-001', 10]],
  },
  {
    id: 'hSD01-001 EN',
    display: 'hSD01 - Start Deck – Tokino Sora & AZKi (EN)',
    name: 'Start Deck – Tokino Sora & AZKi',
    edition: 'EN',
    oshi: 'hSD01-001',
    oshiOptions: ['hSD01-001', 'hSD01-002'],
    mainDeck: [
      ['hBP01-021', 4], ['hSD01-004', 3], ['hSD01-005', 3], ['hSD01-006', 2], ['hSD01-007', 2],
      ['hBP01-044', 4], ['hSD01-009', 3], ['hSD01-010', 3], ['hSD01-011', 2], ['hSD01-012', 2],
      ['hSD01-013', 2], ['hSD01-014', 2], ['hSD01-015', 2], ['hSD01-016', 3], ['hSD01-017', 3],
      ['hBP01-104', 2], ['hSD01-018', 2], ['hSD01-019', 2], ['hSD01-020', 2], ['hSD01-021', 2],
    ],
    cheerDeck: [['hY01-001', 10], ['hY02-001', 10]],
  },
  {
    id: 'hSD02-001',
    display: 'hSD02 - Start Deck (Red) Nakiri Ayame',
    name: 'Start Deck (Red) Nakiri Ayame',
    edition: 'JP',
    oshi: 'hSD02-001',
    mainDeck: [
      ['hSD02-002', 6], ['hSD02-003', 4], ['hSD02-004', 2], ['hSD02-005', 4], ['hSD02-006', 4],
      ['hSD02-007', 2], ['hSD02-008', 2], ['hSD02-009', 2], ['hSD02-010', 2], ['hSD02-011', 2],
      ['hSD02-012', 4], ['hSD02-013', 2], ['hSD02-014', 2], ['hBP01-104', 1], ['hBP01-108', 1],
      ['hSD01-016', 4], ['hSD01-017', 2], ['hSD01-018', 4],
    ],
    cheerDeck: [['hY03-001', 20]],
  },
  {
    id: 'hSD03-001',
    display: 'hSD03 - Start Deck (Blue) Nekomata Okayu',
    name: 'Start Deck (Blue) Nekomata Okayu',
    edition: 'JP',
    oshi: 'hSD03-001',
    mainDeck: [
      ['hSD03-002', 6], ['hSD03-003', 4], ['hSD03-004', 2], ['hSD03-005', 4], ['hSD03-006', 4],
      ['hSD03-007', 2], ['hSD03-008', 2], ['hSD03-009', 2], ['hSD03-010', 2], ['hSD03-011', 2],
      ['hSD03-012', 4], ['hSD03-013', 2], ['hSD03-014', 2], ['hBP01-105', 2], ['hBP01-108', 2],
      ['hSD01-016', 4], ['hSD01-017', 2], ['hSD01-019', 2],
    ],
    cheerDeck: [['hY04-001', 20]],
  },
  {
    id: 'hSD04-001',
    display: 'hSD04 - Start Deck (Purple) Yuzuki Choco',
    name: 'Start Deck (Purple) Yuzuki Choco',
    edition: 'JP',
    oshi: 'hSD04-001',
    mainDeck: [
      ['hSD04-002', 6], ['hSD04-003', 4], ['hSD04-004', 2], ['hSD04-005', 4], ['hSD04-006', 4],
      ['hSD04-007', 2], ['hSD04-008', 2], ['hSD04-009', 2], ['hSD04-010', 2], ['hSD04-011', 2],
      ['hSD04-012', 4], ['hSD04-013', 2], ['hSD04-014', 2], ['hBP01-104', 2], ['hBP01-106', 2],
      ['hSD01-016', 4], ['hSD01-017', 2], ['hSD01-019', 2],
    ],
    cheerDeck: [['hY05-001', 20]],
  },
  {
    id: 'hSD05-001',
    display: 'hSD05 - Start Deck (White) Todoroki Hajime',
    name: 'Start Deck (White) Todoroki Hajime',
    edition: 'JP',
    oshi: 'hSD05-001',
    mainDeck: [
      ['hSD05-002', 6], ['hSD05-003', 4], ['hSD05-004', 2], ['hSD05-005', 4], ['hSD05-006', 4],
      ['hSD05-007', 2], ['hSD05-008', 2], ['hSD05-009', 2], ['hSD05-010', 2], ['hSD05-011', 2],
      ['hSD05-012', 2], ['hSD05-013', 2], ['hSD05-014', 2], ['hSD01-016', 4], ['hSD01-017', 2],
      ['hBP01-104', 2], ['hBP01-108', 2], ['hPR-002', 4],
    ],
    cheerDeck: [['hY01-001', 20]],
  },
  {
    id: 'hSD06-001',
    display: 'hSD06 - Start Deck (Green) Kazama Iroha',
    name: 'Start Deck (Green) Kazama Iroha',
    edition: 'JP',
    oshi: 'hSD06-001',
    mainDeck: [
      ['hBP01-048', 6], ['hSD06-002', 4], ['hSD06-003', 2], ['hSD06-004', 4], ['hSD06-005', 4],
      ['hBP01-050', 2], ['hSD06-006', 2], ['hSD06-007', 2], ['hSD06-008', 2], ['hSD06-009', 2],
      ['hSD06-010', 2], ['hSD06-011', 2], ['hSD06-012', 2], ['hSD01-016', 4], ['hSD01-017', 2],
      ['hBP01-104', 2], ['hBP02-076', 2], ['hBP02-080', 4],
    ],
    cheerDeck: [['hY02-001', 20]],
  },
  {
    id: 'hSD07-001',
    display: 'hSD07 - Start Deck (Yellow) Shiranui Flare',
    name: 'Start Deck (Yellow) Shiranui Flare',
    edition: 'JP',
    oshi: 'hSD07-001',
    mainDeck: [
      ['hSD07-002', 6], ['hSD07-003', 4], ['hSD07-004', 2], ['hSD07-005', 4], ['hSD07-006', 4],
      ['hSD07-007', 2], ['hSD07-008', 2], ['hSD07-009', 2], ['hSD07-010', 2], ['hSD07-011', 2],
      ['hSD07-012', 2], ['hSD07-013', 2], ['hSD07-014', 4], ['hSD07-015', 2], ['hSD01-016', 4],
      ['hSD01-017', 2], ['hSD01-018', 2], ['hBP01-104', 2],
    ],
    cheerDeck: [['hY06-001', 20]],
  },
  {
    id: 'hSD08-001',
    display: 'hSD08 - Start Deck (White) Amane Kanata',
    name: 'Start Deck (White) Amane Kanata',
    edition: 'JP',
    oshi: 'hSD08-001',
    mainDeck: [
      ['hBP01-009', 12], ['hSD08-002', 2], ['hBP01-011', 4], ['hBP01-013', 4], ['hSD08-003', 2],
      ['hSD08-004', 2], ['hSD08-005', 2], ['hSD08-006', 2], ['hSD08-007', 2], ['hSD01-016', 4],
      ['hSD01-017', 3], ['hBP01-108', 2], ['hBP02-084', 2], ['hBP03-093', 4], ['hBP01-116', 3],
    ],
    cheerDeck: [['hY01-001', 20]],
  },
  {
    id: 'hSD09-001',
    display: 'hSD09 - Start Deck (Red) Houshou Marine',
    name: 'Start Deck (Red) Houshou Marine',
    edition: 'JP',
    oshi: 'hSD09-001',
    mainDeck: [
      ['hBP02-028', 12], ['hSD09-002', 2], ['hBP02-030', 4], ['hBP02-032', 4], ['hSD09-003', 2],
      ['hSD09-004', 2], ['hSD09-005', 2], ['hSD09-006', 2], ['hSD09-007', 2], ['hSD01-016', 4],
      ['hSD01-017', 3], ['hBP01-108', 2], ['hBP02-084', 2], ['hBP02-085', 4], ['hBP02-095', 3],
    ],
    cheerDeck: [['hY03-001', 20]],
  },
  {
    id: 'hSD10-001',
    display: 'hSD10 - Start Deck [FLOW GLOW] Rindo Chihaya',
    name: 'Start Deck [FLOW GLOW] Rindo Chihaya',
    edition: 'JP',
    oshi: 'hSD10-001',
    mainDeck: [
      ['hSD10-002', 8], ['hSD10-003', 4], ['hSD10-004', 2], ['hSD10-005', 2], ['hSD10-006', 4],
      ['hSD10-007', 4], ['hSD10-008', 2], ['hSD10-009', 2], ['hSD10-010', 3], ['hSD10-011', 4],
      ['hSD10-012', 4], ['hSD10-013', 2], ['hSD01-016', 4], ['hSD01-017', 2], ['hBP01-104', 2],
      ['hBP02-077', 1],
    ],
    cheerDeck: [['hY02-001', 13], ['hY05-001', 7]],
  },
  {
    id: 'hSD11-001',
    display: 'hSD11 - Start Deck [FLOW GLOW] Koganei Niko',
    name: 'Start Deck [FLOW GLOW] Koganei Niko',
    edition: 'JP',
    oshi: 'hSD11-001',
    mainDeck: [
      ['hSD11-002', 8], ['hSD11-003', 4], ['hSD11-004', 2], ['hSD11-005', 2], ['hSD11-006', 4],
      ['hSD11-007', 4], ['hSD11-008', 2], ['hSD11-009', 2], ['hSD10-010', 3], ['hSD10-011', 4],
      ['hSD10-012', 4], ['hSD10-013', 2], ['hSD01-016', 4], ['hSD01-017', 2], ['hSD01-019', 1],
      ['hBP01-104', 2],
    ],
    cheerDeck: [['hY06-001', 13], ['hY04-001', 7]],
  },
  {
    id: 'hSD12-001',
    display: 'hSD12 - Start Deck [Advent]',
    name: 'Start Deck [Advent]',
    edition: 'JP',
    oshi: 'hSD12-001',
    oshiOptions: ['hSD12-001', 'hSD12-002'],
    mainDeck: [
      ['hSD12-003', 2], ['hSD12-004', 2], ['hSD12-005', 2], ['hSD12-006', 2], ['hSD12-007', 3],
      ['hSD12-008', 2], ['hSD12-009', 3], ['hSD12-010', 3], ['hSD12-011', 3], ['hSD12-012', 2],
      ['hSD12-013', 2], ['hSD12-014', 2], ['hSD12-015', 2], ['hSD12-016', 2], ['hBP04-050', 3],
      ['hBP04-063', 3], ['hSD01-016', 4], ['hBP01-108', 1], ['hBP04-096', 2], ['hBP01-104', 2],
      ['hBP02-077', 1], ['hBP05-074', 2],
    ],
    cheerDeck: [['hY04-001', 10], ['hY05-001', 10]],
  },
  {
    id: 'hSD13-001',
    display: 'hSD13 - Start Deck [Justice]',
    name: 'Start Deck [Justice]',
    edition: 'JP',
    oshi: 'hSD13-001',
    oshiOptions: ['hSD13-001', 'hSD13-002'],
    mainDeck: [
      ['hSD13-003', 6], ['hSD13-004', 2], ['hSD13-005', 2], ['hSD13-006', 2], ['hSD13-007', 3],
      ['hSD13-008', 4], ['hSD13-009', 2], ['hSD13-010', 2], ['hSD13-011', 2], ['hSD13-012', 2],
      ['hSD13-013', 3], ['hSD13-014', 2], ['hSD13-015', 2], ['hSD13-016', 2], ['hSD13-017', 2],
      ['hSD13-018', 2], ['hSD01-016', 4], ['hSD01-019', 1], ['hBP01-104', 2], ['hBP05-074', 2],
      ['hBP03-088', 1],
    ],
    cheerDeck: [['hY03-001', 10], ['hY06-001', 10]],
  },
  {
    id: 'hSD14-001',
    display: 'hSD14 - Live Start Deck Shirakami Fubuki',
    name: 'Live Start Deck Shirakami Fubuki',
    edition: 'JP',
    oshi: 'hSD14-001',
    mainDeck: [
      ['hSD14-002', 4], ['hSD14-003', 4], ['hSD14-004', 4], ['hSD14-005', 4], ['hSD14-006', 4],
      ['hSD14-007', 4], ['hSD14-008', 4], ['hSD14-009', 4], ['hSD14-010', 4], ['hSD14-011', 4],
      ['hSD01-017', 3], ['hBP01-104', 2], ['hSD01-019', 1], ['hBP02-077', 1], ['hBP02-084', 3],
    ],
    cheerDeck: [['hY01-001', 20]],
  },
  {
    id: 'hSD15-001',
    display: 'hSD15 - Live Start Deck Juufuutei Raden',
    name: 'Live Start Deck Juufuutei Raden',
    edition: 'JP',
    oshi: 'hSD15-001',
    mainDeck: [
      ['hSD15-002', 4], ['hSD15-003', 4], ['hSD15-004', 4], ['hSD15-005', 4], ['hSD15-006', 4],
      ['hSD15-007', 4], ['hSD15-008', 4], ['hSD15-009', 4], ['hSD15-010', 4], ['hSD14-010', 4],
      ['hSD01-017', 3], ['hBP01-104', 2], ['hSD01-019', 1], ['hBP02-077', 1], ['hBP02-084', 3],
    ],
    cheerDeck: [['hY02-001', 20]],
  },
  {
    id: 'hSD16-001',
    display: 'hSD16 - Live Start Deck Sakura Miko',
    name: 'Live Start Deck Sakura Miko',
    edition: 'JP',
    oshi: 'hSD16-001',
    mainDeck: [
      ['hSD16-002', 4], ['hSD16-003', 4], ['hSD16-004', 4], ['hSD16-005', 4], ['hSD16-006', 4],
      ['hSD16-007', 4], ['hSD16-008', 4], ['hSD16-009', 4], ['hSD14-010', 4], ['hSD01-017', 3],
      ['hBP01-104', 2], ['hSD01-019', 1], ['hBP02-077', 1], ['hBP02-084', 3], ['hBP03-107', 4],
    ],
    cheerDeck: [['hY03-001', 20]],
  },
  {
    id: 'hSD17-001',
    display: 'hSD17 - Live Start Deck Hoshimachi Suisei',
    name: 'Live Start Deck Hoshimachi Suisei',
    edition: 'JP',
    oshi: 'hSD17-001',
    mainDeck: [
      ['hSD17-002', 4], ['hSD17-003', 4], ['hSD17-004', 4], ['hSD17-005', 4], ['hSD17-006', 4],
      ['hSD17-007', 4], ['hSD17-008', 4], ['hSD17-009', 4], ['hSD17-010', 4], ['hSD14-010', 4],
      ['hSD01-017', 3], ['hBP01-104', 2], ['hSD01-019', 1], ['hBP02-077', 1], ['hBP02-084', 3],
    ],
    cheerDeck: [['hY04-001', 20]],
  },
  {
    id: 'hSD18-001',
    display: 'hSD18 - Live Start Deck Mori Calliope',
    name: 'Live Start Deck Mori Calliope',
    edition: 'JP',
    oshi: 'hSD18-001',
    mainDeck: [
      ['hSD18-002', 4], ['hSD18-003', 4], ['hSD18-004', 4], ['hSD18-005', 4], ['hSD18-006', 4],
      ['hSD18-007', 4], ['hSD18-008', 4], ['hSD18-009', 4], ['hSD14-010', 4], ['hSD01-017', 3],
      ['hBP01-104', 2], ['hBP02-077', 2], ['hBP02-084', 3], ['hBP02-088', 4],
    ],
    cheerDeck: [['hY05-001', 20]],
  },
  {
    id: 'hSD19-001',
    display: 'hSD19 - Live Start Deck Oozora Subaru',
    name: 'Live Start Deck Oozora Subaru',
    edition: 'JP',
    oshi: 'hSD19-001',
    mainDeck: [
      ['hSD19-002', 4], ['hSD19-003', 4], ['hSD19-004', 4], ['hSD19-005', 4], ['hSD19-006', 4],
      ['hSD19-007', 4], ['hSD19-008', 4], ['hSD19-009', 4], ['hSD19-010', 4], ['hSD14-010', 4],
      ['hSD01-017', 3], ['hBP01-104', 2], ['hSD01-019', 1], ['hBP02-077', 1], ['hBP02-084', 3],
    ],
    cheerDeck: [['hY06-001', 20]],
  },
  {
    id: 'hSD20-001',
    display: 'hSD20 - Start Deck [ASOBI★MAWARI-TAI!] Hyakuto Kyoko',
    name: 'Start Deck [ASOBI★MAWARI-TAI!] Hyakuto Kyoko',
    edition: 'JP',
    oshi: 'hSD20-001',
    mainDeck: [
      ['hSD20-002', 5], ['hSD20-003', 4], ['hSD20-004', 4], ['hSD20-005', 2], ['hSD20-006', 2],
      ['hSD20-007', 4], ['hSD20-008', 5], ['hSD20-009', 2], ['hSD20-010', 2], ['hSD20-011', 2],
      ['hSD20-012', 4], ['hSD20-013', 2], ['hSD20-014', 2], ['hBP01-104', 2], ['hBP05-074', 2],
      ['hSD01-017', 2], ['hSD14-010', 4],
    ],
    cheerDeck: [['hY03-001', 15], ['hY04-001', 5]],
  },
  {
    id: 'hSD21-001',
    display: 'hSD21 - Start Deck [ASOBI★MAWARI-TAI!] Achichi Mela',
    name: 'Start Deck [ASOBI★MAWARI-TAI!] Achichi Mela',
    edition: 'JP',
    oshi: 'hSD21-001',
    mainDeck: [
      ['hSD21-002', 5], ['hSD21-003', 4], ['hSD21-004', 4], ['hSD21-005', 2], ['hSD21-006', 2],
      ['hSD21-007', 4], ['hSD21-008', 2], ['hSD20-008', 5], ['hSD20-009', 2], ['hSD20-010', 2],
      ['hSD20-011', 2], ['hSD20-012', 4], ['hSD20-013', 2], ['hBP01-104', 2], ['hBP05-074', 2],
      ['hSD01-017', 2], ['hSD14-010', 4],
    ],
    cheerDeck: [['hY05-001', 15], ['hY04-001', 5]],
  },
];

export function formatStarterDeckText(deck: StarterDeckPreset, oshiOverride?: string): string {
  const oshiCode = oshiOverride || deck.oshi;
  const lines: string[] = [
    `# ${deck.display}`,
    '# Oshi',
    `1 ${oshiCode}`,
    '# Main Deck',
    ...deck.mainDeck.map(([code, qty]) => `${qty} ${code}`),
    '# Cheer Deck',
    ...deck.cheerDeck.map(([code, qty]) => `${qty} ${code}`),
  ];
  return lines.join('\n');
}
