import type { Profile, ProfileId } from "./types";

export const PROFILES: Record<ProfileId, Profile> = {
  auto: {
    id: "auto",
    name: "Whatever I did",
    itemNoun: "thing",
    recallMode: "quiz",
    placeholder: "anything the browser could not see",
    instruction:
      "Their day may mix several kinds of work — studying, building, screening, reading. " +
      "Do not force it into one shape. Judge each item on its own: something they learned " +
      "becomes a concept with a recall question; something they did becomes an activity; " +
      "something they looked up becomes a reference. A single day can produce all three.",
  },
  study: {
    id: "study",
    name: "Study / interview prep",
    itemNoun: "topic",
    recallMode: "quiz",
    placeholder:
      "went through SDLC + STLC, wrote test cases for the login page, boundary value stuff. got confused on severity vs priority",
    instruction:
      "The person is studying. Each item is a concept or topic they covered. " +
      "Write a recall question that tests whether they actually understood the concept, " +
      "not whether they remember the wording. Prefer applied scenarios over definitions.",
  },
  work: {
    id: "work",
    name: "Work / building",
    itemNoun: "task",
    recallMode: "resume",
    placeholder:
      "refactored the auth middleware, token expiry check was using < instead of <=. started on the rate limiter, half done",
    instruction:
      "The person is doing project work. Each item is a task, decision, or change they made. " +
      "The recall question should help them re-enter the work: what state something is in, " +
      "why a decision was made, or what the next move on it is.",
  },
  research: {
    id: "research",
    name: "Research",
    itemNoun: "thread",
    recallMode: "thread",
    placeholder:
      "read two papers on retrieval augmentation. still unclear how they handle chunk overlap. found a dataset worth checking",
    instruction:
      "The person is researching. Each item is a source, finding, or open question. " +
      "The recall question should surface the open question or the key claim, " +
      "so they can pick the thread back up.",
  },
  media: {
    id: "media",
    name: "Watching / reading",
    itemNoun: "thread",
    recallMode: "thread",
    placeholder:
      "watched 3 episodes. the brother turned out to be the one who sent the letter. still no idea who the woman at the station is",
    instruction:
      "The person is following a story. Each item is a plot thread, character, or open mystery. " +
      "The recall question should remind them where a thread stood, without spoiling ahead of where they are.",
  },
  custom: {
    id: "custom",
    name: "Custom",
    itemNoun: "item",
    recallMode: "quiz",
    placeholder: "what did you work on today?",
    instruction:
      "Extract the meaningful units of what the person did and write a recall question for each.",
  },
};

export const PROFILE_LIST = Object.values(PROFILES);

export function getProfile(id: ProfileId): Profile {
  return PROFILES[id] ?? PROFILES.auto;
}

/**
 * Works out what kind of day it was from what was actually captured, weighted by
 * time spent — so the user never has to declare a mode up front, and a day that
 * changes shape halfway through is not forced into the wrong one.
 */
export function detectProfile(
  pages: Array<{ archetype: string; activeSeconds: number }>,
): ProfileId {
  if (pages.length === 0) return "auto";

  const weight: Record<string, number> = {};
  let total = 0;
  for (const p of pages) {
    const s = p.activeSeconds || 0;
    weight[p.archetype] = (weight[p.archetype] ?? 0) + s;
    total += s;
  }
  if (total === 0) return "auto";

  const share = (k: string) => (weight[k] ?? 0) / total;
  const learning = share("article") + share("video");
  const doing = share("dashboard") + share("code");

  // Only commit to a mode when the day clearly leans one way; a mixed day is
  // better served by the general instruction than by the wrong specialist one.
  if (learning > 0.65) return "study";
  if (doing > 0.65) return "work";
  if (share("social") + share("video") > 0.7) return "media";
  return "auto";
}
