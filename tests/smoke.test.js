import test from "node:test";import assert from "node:assert/strict";import {watermarkFor,hashValue} from "../utils.js";
test("watermark is deterministic and member-specific",()=>{const a=watermarkFor(1,"GHOST-AAAA"),b=watermarkFor(1,"GHOST-AAAA"),c=watermarkFor(2,"GHOST-AAAA");assert.equal(a,b);assert.notEqual(a,c);assert.match(a,/^GHOST-WM-[A-F0-9]{4}-[A-F0-9]{2}$/)});
test("hashValue is deterministic",()=>{assert.equal(hashValue("x"),hashValue("x"));assert.notEqual(hashValue("x"),hashValue("y"))});
