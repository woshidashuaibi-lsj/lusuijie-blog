import { biographyPrompt, parseBiography, type BioEvent, type BioSection } from './biography';
import { completeChat, proseModel, scanModel } from './gateway';
import { mergePrompt, parseMerge, type MergeDecision } from './merge';
import { chapterCardPrompt, parseChapterCard, type ChapterCard } from './scan';

export interface ChronicleScanner {
  scan(input: {
    title: string;
    content: string;
    known: { name: string; aliases: string[] }[];
    previousQuotes: string[];
  }): Promise<ChapterCard>;
  merge(input: {
    fresh: { id: string; name: string; aliases: string[]; branch: string; lastChapterIndex: number }[];
    existing: { id: string; name: string; aliases: string[]; branch: string; lastChapterIndex: number }[];
  }): Promise<MergeDecision[]>;
  writeBio(name: string, events: BioEvent[]): Promise<BioSection[]>;
}

export function createGatewayScanner(): ChronicleScanner {
  return {
    async scan(input) {
      const prompt = chapterCardPrompt(input);
      const raw = await completeChat(scanModel(), prompt.system, prompt.user);
      return parseChapterCard(raw, input.content, input.previousQuotes);
    },
    async merge(input) {
      const prompt = mergePrompt(input);
      const raw = await completeChat(proseModel(), prompt.system, prompt.user);
      const allowed = new Set([...input.fresh, ...input.existing].map(person => person.id));
      return parseMerge(raw, allowed);
    },
    async writeBio(name, events) {
      const prompt = biographyPrompt(name, events);
      const raw = await completeChat(proseModel(), prompt.system, prompt.user);
      return parseBiography(raw, new Set(events.map(event => event.id)));
    },
  };
}
