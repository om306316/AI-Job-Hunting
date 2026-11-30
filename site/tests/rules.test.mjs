import { after, before, test } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, serverTimestamp } from "firebase/firestore";
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-opening-room", firestore: {
    host: "127.0.0.1", port: 8080, rules: readFileSync("firestore.rules", "utf8"),
  } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db,"privateConfig","owner"), {email:"owner@example.com"});
    await setDoc(doc(db,"trackerJobs","one"), {title:"Software Engineer"});
  });
});
after(async () => env?.cleanup());
function owner(email="owner@example.com", verified=true) {
  return env.authenticatedContext(email, {email, email_verified:verified,
    firebase: { sign_in_provider:"google.com" }}).firestore();
}
test("unauthenticated, other accounts and unverified emails cannot read jobs/history", async () => {
  for (const db of [env.unauthenticatedContext().firestore(), owner("other@example.com"), owner("owner@example.com",false)]) {
    await assertFails(getDocs(collection(db,"trackerJobs")));
    await assertFails(getDocs(collection(db,"applications")));
  }
  await assertSucceeds(getDoc(doc(owner(),"trackerJobs","one")));
});
test("owner may only write valid user-owned application fields with server timestamps", async () => {
  const db = owner(), ref = doc(db,"applications","one");
  await assertSucceeds(setDoc(ref,{applied:true,appliedAt:serverTimestamp(),rejectionReceived:false,rejectedAt:null}));
  const previous = (await getDoc(ref)).data();
  await assertSucceeds(setDoc(ref,{...previous,rejectionReceived:true,rejectedAt:serverTimestamp()}));
  await assertFails(setDoc(ref,{...previous,title:"forged title"}));
  await assertFails(setDoc(ref,{...previous,appliedAt:new Date(0)}));
  await assertFails(setDoc(ref,{applied:false,appliedAt:null,rejectionReceived:true,rejectedAt:serverTimestamp()}));
  await assertFails(setDoc(doc(db,"applications","missing"),{applied:true,appliedAt:serverTimestamp(),rejectionReceived:false,rejectedAt:null}));
  await assertSucceeds(setDoc(ref,{applied:false,appliedAt:null,rejectionReceived:false,rejectedAt:null}));
});
test("tracker/config/status are admin-only and refresh requests have a strict shape", async () => {
  const db = owner();
  await assertFails(setDoc(doc(db,"trackerJobs","one"),{title:"forged"}));
  await assertFails(getDoc(doc(db,"privateConfig","owner")));
  await assertFails(setDoc(doc(db,"privateConfig","owner"),{email:"other@example.com"}));
  await assertFails(setDoc(doc(db,"trackerMeta","status"),{complete:44}));
  await assertSucceeds(setDoc(doc(db,"refreshRequests","current"),{requestedAt:serverTimestamp()}));
  await assertFails(setDoc(doc(db,"refreshRequests","current"),{requestedAt:serverTimestamp(),command:"anything"}));
});
