
import { Recipe } from "../types";
import { supabase } from "./supabaseClient";
import { readAiText } from "./aiStream";
import type { AiLibraryNames } from "./aiRecipe";
import type { RecipeProposal } from "./recipeChanges";
import { retryOnDrop, withConnectionCode } from "./aiConnection";

export class GeminiService {
  private getCacheKey(input: any): string {
    const str = JSON.stringify(input);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return hash.toString();
  }

  private getCache(key: string): any | null {
    try {
      const cached = localStorage.getItem(`gemini_cache_${key}`);
      return cached ? JSON.parse(cached) : null;
    } catch (e) {
      return null;
    }
  }

  private setCache(key: string, value: any): void {
    try {
      localStorage.setItem(`gemini_cache_${key}`, JSON.stringify(value));
    } catch (e) {
      // Silently fail if localStorage is full
    }
  }

  private async getAuthSession() {
    try {
      const { data } = await supabase?.auth?.getSession() ?? {};
      return data?.session ?? null;
    } catch (e) {
      return null;
    }
  }

  /** library: the names the AI may pick from, so the recipe uses ingredients the user knows */
  async generateRecipe(prompt: string, library?: AiLibraryNames): Promise<Recipe> {
    // Counted up when older answers may not be used again ('recipe3': some had no amounts)
    const cacheKey = `recipe3_${this.getCacheKey({ prompt, library })}`;
    const cached = this.getCache(cacheKey);
    if (cached) return cached;

    const session = await this.getAuthSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }

    const data = await retryOnDrop(async (): Promise<Recipe> => {
      const response = await fetch('/api/generate-recipe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, library })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw Object.assign(new Error(errorData.error || 'Failed to generate recipe'), { code: errorData.code });
      }

      return await response.json();
    });
    this.setCache(cacheKey, data);
    return data;
  }

  /** Asks for changes to a recipe. Not kept: asking again may give another proposal. */
  async adaptRecipe(request: { recipe: object; question: string; library: AiLibraryNames; stock?: AiLibraryNames; lang: string }): Promise<RecipeProposal> {
    const session = await this.getAuthSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }

    return retryOnDrop(async (): Promise<RecipeProposal> => {
      const response = await fetch('/api/adapt-recipe', { method: 'POST', headers, body: JSON.stringify(request) });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw Object.assign(new Error(errorData.error || 'Failed to adapt recipe'), { code: errorData.code });
      }
      return await response.json();
    });
  }

  /** onText gets all text so far while the answer is being written */
  async analyzeTasting(recipe: Recipe, notes: string, onText?: (text: string) => void): Promise<string> {
    const cacheKey = `tasting_${this.getCacheKey({ recipeId: recipe.id, name: recipe.name, notes })}`;
    const cached = this.getCache(cacheKey);
    if (cached) return cached;

    const session = await this.getAuthSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }

    const resultText = await withConnectionCode(async () => {
      const response = await fetch('/api/analyze-tasting', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recipe, notes, stream: true })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw Object.assign(new Error(errorData.error || 'Failed to analyze tasting'), { code: errorData.code });
      }

      return await readAiText(response, onText);
    });
    this.setCache(cacheKey, resultText);
    return resultText;
  }

  /** onText gets all text so far while the answer is being written */
  async analyzeRecipe(recipe: Recipe, onText?: (text: string) => void): Promise<string> {
    const cacheKey = `recipe_analysis_${this.getCacheKey({ id: recipe.id, name: recipe.name, ingredients: recipe.ingredients })}`;
    const cached = this.getCache(cacheKey);
    if (cached) return cached;

    const session = await this.getAuthSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }

    const resultText = await withConnectionCode(async () => {
      const response = await fetch('/api/analyze-recipe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recipe, stream: true })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw Object.assign(new Error(errorData.error || 'Failed to analyze recipe'), { code: errorData.code });
      }

      return await readAiText(response, onText);
    });
    this.setCache(cacheKey, resultText);
    return resultText;
  }
}
