import { describe, expect, it } from "vitest";
import { companionRegistry, routeLearningGoal } from "./orchestrator";

describe("Skunky advisory routing", () => {
  it("routes a subnetting request to networking", () => {
    expect(routeLearningGoal("I need help with VLAN and subnet routing").companionId).toBe("networking");
  });
  it.each(["I want to understand VLANs and subnetting", "I want to learn networking", "Configure routers and switches"])("recognizes networking variants: %s", (goal) => {
    expect(routeLearningGoal(goal).companionId).toBe("networking");
  });
  it.each(["I want to learn cybersecurity", "Start with cyber security"])("recognizes security variants: %s", (goal) => {
    expect(routeLearningGoal(goal).companionId).toBe("cybersecurity");
  });
  it("routes a specific IBM system request", () => {
    expect(routeLearningGoal("I want to learn IBM Storage Scale").companionId).toBe("ibm");
  });
  it("does not mistake a substring for a skill", () => {
    expect(routeLearningGoal("cloudless").companionId).toBeNull();
  });
  it("falls back to assessment for unknown or conflicting requests", () => {
    expect(routeLearningGoal("").nextAction).toBe("assess");
    expect(routeLearningGoal("help with cloud and security").companionId).toBeNull();
    expect(routeLearningGoal("I want to learn cloud azure and cyber security").companionId).toBeNull();
    expect(routeLearningGoal("cyber security with Azure and AWS").nextAction).toBe("assess");
  });
  it("registers unique specialist ids", () => {
    expect(new Set(companionRegistry.map((item) => item.id)).size).toBe(companionRegistry.length);
  });
});
