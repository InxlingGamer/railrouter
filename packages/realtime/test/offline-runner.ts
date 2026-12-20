import { test } from "node:test";
import { decoderCases, matcherCases, lifecycleCases } from "./fixtures/synthetic/cases.ts";
decoderCases(test); matcherCases(test); lifecycleCases(test);

