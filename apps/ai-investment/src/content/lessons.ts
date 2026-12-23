/**
 * Market lessons. This repo is public: lessons hold general market content only.
 * The link to the user's own holdings is computed on the device from exposure tags.
 */
export type ClaimKind = 'fact' | 'report' | 'assessment';
export interface Claim { title: string; text: string; kind: ClaimKind; sources: number[] }
export interface Lesson {
  id: string; date: string; title: string; minutes: number;
  short: string[];
  happened: Claim[];
  concept: { title: string; sources?: number[]; paragraphs: string[]; example: { title: string; rows: [string, string, string][]; head: [string, string, string]; conclusion: string } };
  chain: { title: string; sources?: number[]; steps: string[] };
  forCase: Claim[]; againstCase: Claim[];
  unknown: string[];
  exposures: { tag: string; title: string; text: string; sources?: number[] }[];
  lookThrough: { tag: string; weight: number; label: string; text: string; sources: number[] }[];
  watch: { when: string; what: string; why: string; sources?: number[] }[];
  words: { term: string; meaning: string }[];
  quiz: { q: string; options: string[]; answer: number; explain: string }[];
  sources: { name: string; date: string; url: string }[];
}

const files = import.meta.glob<{ default: Lesson }>('./lessons/*.json', { eager: true });
export const LESSONS: Lesson[] = Object.values(files).map((m) => m.default).sort((a, b) => (a.date < b.date ? 1 : -1));
