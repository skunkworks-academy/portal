import { test } from "vitest";
import * as proposalApi from "../src/basic-profile-proposal";
import { AccountProfileController } from "../src/account-profile";
import { registerBasicProfileProposalTests } from "./basicProfileProposal.cases.mjs";

registerBasicProfileProposalTests(test, proposalApi, AccountProfileController);
