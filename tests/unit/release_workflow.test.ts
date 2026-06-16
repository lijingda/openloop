import { readFile } from "node:fs/promises";

import { describe, expect, test } from "vitest";

describe("release workflow", () => {
  test("uses package.json.version as the release source of truth", async () => {
    const workflow = await readWorkflow();

    expect(workflow).toContain(
      'VERSION="$(node -p "require(\'./package.json\').version")"',
    );
    expect(workflow).toContain('TAG="v${VERSION}"');
    expect(workflow).not.toContain("npm version ");
  });

  test("publishes releases from main through GitHub and npm", async () => {
    const workflow = await readWorkflow();

    expect(workflow).toContain("branches:\n      - main");
    expect(workflow).toContain("contents: write");
    expect(workflow).toContain("id-token: write");
    expect(workflow).toContain("git push origin");
    expect(workflow).toContain("NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}");
    expect(workflow).toContain("npm publish --access public");
    expect(workflow).toContain("gh release create");
  });

  test("continues when a previous release attempt left npm or GitHub release missing", async () => {
    const workflow = await readWorkflow();

    expect(workflow).toContain('NPM_PUBLISHED="false"');
    expect(workflow).toContain('GITHUB_RELEASE_EXISTS="false"');
    expect(workflow).toContain(
      '"$NPM_PUBLISHED" == "false" || "$GITHUB_RELEASE_EXISTS" == "false"',
    );
    expect(workflow).toContain(
      "tag, GitHub Release, and npm package already exist",
    );
  });
});

async function readWorkflow(): Promise<string> {
  const content = await readFile(
    new URL("../../.github/workflows/publish.yml", import.meta.url),
    "utf8",
  );
  return content.replace(/\r\n/g, "\n");
}
