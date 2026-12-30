/**
 * Redline Contract & Document Diff Engine powered by `diff` (kpdecker/jsdiff).
 * Computes word-level additions, removals, and similarity percentage between v1 and v2.
 */

import { diffWords } from 'diff';

export interface DiffHunk {
  value: string;
  added: boolean;
  removed: boolean;
}

export interface DocumentRedlineDiffResult {
  addedWords: number;
  removedWords: number;
  unchangedWords: number;
  similarityPercent: number;
  changedBlocks: number;
  hunks: DiffHunk[];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function computeDocumentRedlineDiff(
  originalText: string,
  revisedText: string
): DocumentRedlineDiffResult {
  const left = originalText || '';
  const right = revisedText || '';

  const parts = diffWords(left, right);
  let addedWords = 0;
  let removedWords = 0;
  let unchangedWords = 0;
  let changedBlocks = 0;

  const hunks: DiffHunk[] = parts.map((part) => {
    const words = countWords(part.value);
    const added = Boolean(part.added);
    const removed = Boolean(part.removed);
    if (added) {
      addedWords += words;
      changedBlocks += 1;
    } else if (removed) {
      removedWords += words;
      changedBlocks += 1;
    } else {
      unchangedWords += words;
    }
    return {
      value: part.value,
      added,
      removed,
    };
  });

  const totalDenominator = unchangedWords + Math.max(addedWords, removedWords);
  const similarityPercent =
    totalDenominator === 0 ? 100 : Math.max(0, Math.min(100, Math.round((unchangedWords / totalDenominator) * 100)));

  return {
    addedWords,
    removedWords,
    unchangedWords,
    similarityPercent,
    changedBlocks,
    hunks,
  };
}
