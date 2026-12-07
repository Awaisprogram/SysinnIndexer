/**
 * Minimal robots.txt evaluator following Google's documented behaviour:
 * group selection by most specific user-agent, longest matching rule wins, Allow beats Disallow on ties,
 * "*" wildcards and "$" end anchors supported.
 */
export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsRules {
  rules: RobotsRule[];
  /** matching user-agent group, for diagnostics */
  agent: string;
}

function parseGroups(txt: string) {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;
  let lastWasAgent = false;

  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      if (current && value !== "") current.rules.push({ allow: key === "allow", pattern: value });
      // "Disallow:" with an empty value allows everything: nothing to record
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

/** Returns the rules that apply to `agent` (default Googlebot), falling back to "*". */
export function parseRobots(txt: string, agent = "googlebot"): RobotsRules {
  const groups = parseGroups(txt);
  const a = agent.toLowerCase();
  let best: { len: number; rules: RobotsRule[]; name: string } | null = null;
  for (const g of groups) {
    for (const name of g.agents) {
      const matches = name === "*" ? true : a.includes(name) || name.includes(a);
      if (!matches) continue;
      const len = name === "*" ? 0 : name.length;
      if (!best || len > best.len) best = { len, rules: g.rules, name };
      else if (len === best.len) best.rules = best.rules.concat(g.rules); // multiple groups for same agent are merged
    }
  }
  return { rules: best?.rules ?? [], agent: best?.name ?? "none" };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** True when `path` (with query) may be crawled. */
export function isAllowedByRobots(rules: RobotsRules, path: string): { allowed: boolean; rule?: string } {
  let best: { len: number; allow: boolean; pattern: string } | null = null;
  for (const r of rules.rules) {
    if (!patternToRegex(r.pattern).test(path)) continue;
    const len = r.pattern.replace(/\*/g, "").length;
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) {
      best = { len, allow: r.allow, pattern: r.pattern };
    }
  }
  return best ? { allowed: best.allow, rule: `${best.allow ? "Allow" : "Disallow"}: ${best.pattern}` } : { allowed: true };
}
