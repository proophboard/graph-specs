import { describe, expect, it } from "vitest";
import * as lucide from "lucide-react";
import { ICON_NAMES } from "../core/icon-names";
import { isIconName } from "./icon-filter";

describe("isIconName", () => {
  it("selects exactly the icon names the server accepts (generated list)", () => {
    const names = Object.keys(lucide).filter(isIconName).sort();
    expect(names).toEqual([...ICON_NAMES]);
  });
});
