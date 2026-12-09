import type { CardVariant } from '../types';

export type HolomemBloomFilter = 'all' | 'debut' | '1st' | '2nd' | 'buzz' | 'spot';
export type SupportSubtypeFilter =
  | 'all'
  | 'fan'
  | 'mascot'
  | 'event'
  | 'tool'
  | 'item'
  | 'staff'
  | 'limited';

export function matchesHolomemBloomFilter(
  variant: CardVariant,
  bloomFilter: HolomemBloomFilter
): boolean {
  if (bloomFilter === 'all') return true;
  if (variant.cardType !== 'holomem') return false;

  const bloomLower = (variant.bloomLevel || '').toLowerCase();
  const tagsLower = variant.tags.map((t) => t.toLowerCase());
  const nameEnLower = variant.nameEn.toLowerCase();
  const nameJpLower = variant.nameJp.toLowerCase();
  const typeLabelLower = (variant.cardTypeLabel || '').toLowerCase();

  switch (bloomFilter) {
    case 'debut':
      return bloomLower.includes('debut') || tagsLower.includes('debut');
    case '1st':
      return (
        bloomLower.includes('1st') ||
        tagsLower.includes('1st') ||
        bloomLower.includes('first')
      );
    case '2nd':
      return (
        bloomLower.includes('2nd') ||
        tagsLower.includes('2nd') ||
        bloomLower.includes('second')
      );
    case 'buzz':
      return (
        bloomLower.includes('buzz') ||
        tagsLower.some((t) => t.includes('buzz')) ||
        nameEnLower.includes('buzz') ||
        nameJpLower.includes('buzz') ||
        typeLabelLower.includes('buzz')
      );
    case 'spot':
      return bloomLower.includes('spot') || tagsLower.includes('spot');
    default:
      return true;
  }
}

export function matchesSupportSubtypeFilter(
  variant: CardVariant,
  subtypeFilter: SupportSubtypeFilter
): boolean {
  if (subtypeFilter === 'all') return true;
  if (variant.cardType !== 'support') return false;

  const typeLabelLower = (variant.cardTypeLabel || '').toLowerCase();
  const tagsLower = variant.tags.map((t) => t.toLowerCase());
  const nameEnLower = variant.nameEn.toLowerCase();

  return (
    typeLabelLower.includes(subtypeFilter) ||
    tagsLower.includes(subtypeFilter) ||
    nameEnLower.includes(subtypeFilter)
  );
}
