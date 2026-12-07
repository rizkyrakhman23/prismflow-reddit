import { reddit } from '@devvit/web/server';
import { generateDailyChamber, getUtcDateKey } from '../../shared/prismEngine';

export const createPost = async () => {
  const today = getUtcDateKey();
  const chamber = generateDailyChamber(today);
  return await reddit.submitCustomPost({
    title: `✨ PrismFlow #${chamber.chamberNumber}: ${chamber.title} (${today})`
  });
};
