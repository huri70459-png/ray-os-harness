// Blueprint step 4: skills.
// Skills are SKILL.md files with gray-matter frontmatter, loaded from the
// skills/ directory (or CORTEX_SKILLS_DIR). The gate only lets an agent call
// skill.load if the tool is in its `tools`; the runtime also rejects any
// skill name that is not in `agent.skills`.

import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import { z } from 'zod';
import { registry } from '@/lib/tools/registry';

const DIR = process.env.CORTEX_SKILLS_DIR ?? path.resolve(process.cwd(), 'skills');
const NAME = /^[a-z0-9-]{1,48}$/;

export async function skillCatalog(allowed: string[]) {
  const out: { name: string; description: string }[] = [];
  for (const name of allowed) {
    if (!NAME.test(name)) continue;
    try {
      const raw = await fs.readFile(path.join(DIR, name, 'SKILL.md'), 'utf8');
      out.push({ name, description: String(matter(raw).data.description ?? '').slice(0, 200) });
    } catch {
      /* missing skill ignored */
    }
  }
  return out;
}

registry.register({
  name: 'skill.load',
  description: 'Load the full instructions of a skill by name.',
  risk: 'read',
  input: z.object({ name: z.string().regex(NAME) }),
  run: async ({ name }) => {
    const raw = await fs.readFile(path.join(DIR, name, 'SKILL.md'), 'utf8');
    return matter(raw).content.slice(0, 20_000);
  },
});
