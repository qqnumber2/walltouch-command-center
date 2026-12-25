export type Part = [ingredient: string, amount: string];
export interface Formula {
  id: string;
  glass: string;
  parts: Part[];
  garnish: Part[];
  steps: string[];
  source: string;
  version?: string;
}
