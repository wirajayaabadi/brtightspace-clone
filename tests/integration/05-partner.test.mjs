// PRT-01..05, DGV-06: partner database, entity resolution, brands, formats, strategic review, briefs.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BRAND, FORMAT } from "../../scripts/db/seed.mjs";
import * as partner from "../../src/modules/partner/index.ts";
import { actorOf, closePool, db, newVerifiedAccount, PASSWORD, platform, rejectsWith } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const tenant2 = () => actorOf("tenant02@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const fieldError = async (promise, field, message) => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, "invalid_input", `expected invalid_input, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};
const req = (criterion, operator, value, kind = "preference") => ({ criterion, operator, value, kind });

test("the partner database is for NFR; a prospect is created only after look-alikes were shown", async () => {
  for (const actor of [await tenant1(), await dealer1(), await actorOf("admin.uji@brightspace.test")]) {
    await rejectsWith(partner.listPartners(actor), "forbidden");
    await rejectsWith(partner.createProspect(actor, { name: "PT Tidak Berhak", kind: "corporate_tenant" }), "forbidden");
  }
  // A Manager reads the database but does not edit it.
  assert.ok((await partner.listPartners(await manager())).total >= 4);
  await rejectsWith(partner.createProspect(await manager(), { name: "PT Manager Uji", kind: "corporate_tenant" }), "forbidden");

  const first = await partner.createProspect(await officer(), { name: "PT Kopi Sintetis Nusantara", kind: "corporate_tenant", note: "Uji: kontak dari pameran" });
  assert.equal(first.created, true);
  const detail = await partner.getPartner(await officer(), first.id);
  assert.deepEqual([detail.lifecycle, detail.origin, detail.verification, detail.members, detail.note], ["prospect", "nfr_manual", "unverified", 0, "Uji: kontak dari pameran"]);
  // The same company written differently: nothing is created, the existing record is offered instead.
  const again = await partner.createProspect(await officer(), { name: "pt. kopi sintetis nusantara", kind: "corporate_tenant" });
  assert.equal(again.created, false);
  assert.deepEqual(again.candidates.map((c) => [c.id, c.exact]), [[first.id, true]]);
  assert.equal(await n("SELECT count(*) AS n FROM organization WHERE name_key = (SELECT name_key FROM organization WHERE id = $1)", [first.id]), 1);
  // The Officer saw the candidate and states that this is another company: created, and the decision is audited.
  const distinct = await partner.createProspect(await officer(), { name: "PT Kopi Sintetis Nusantara", kind: "corporate_tenant", confirmDistinct: true });
  assert.equal(distinct.created, true);
  const audit = await one("SELECT metadata FROM audit_event WHERE action = 'partner.create' AND object_id = $1", [distinct.id]);
  assert.deepEqual([audit.metadata.candidatesShown, audit.metadata.confirmDistinct], [1, true]);
  // A dealer with the same name is a different kind of partner, not a candidate.
  assert.equal((await partner.createProspect(await officer(), { name: "PT Kopi Sintetis Nusantara", kind: "dealer" })).created, true);
  const page = await partner.listPartners(await officer(), { search: "kopi sintetis", lifecycle: "prospect" });
  assert.deepEqual([page.total, page.items.every((p) => p.lifecycle === "prospect")], [3, true]);
  await fieldError(partner.createProspect(await officer(), { name: "x", kind: "corporate_tenant" }), "name", "validation.organization_name");
});

const B1 = ["name,kind,brand,category,external_id,note",
  "PT Roti Sintetis Jaya,tenant,Roti Uji,food_beverage,EXT-1,Uji impor",
  "PT Laundri Sintetis,tenant,,,EXT-2,",
  "PT Roti Sintetis Jaya,tenant,Roti Uji Dua,food_beverage,EXT-3,baris kembar",
  ",tenant,,,EXT-4,tanpa nama",
  "PT Bengkel Sintetis,bengkel,,,EXT-5,jenis tidak dikenal",
  "PT Brand Uji Satu (simulasi),tenant,,,EXT-6,sudah terdaftar",
  "PT Apotek Sintetis,tenant,Apotek Uji,bukan-kategori,EXT-7,kategori salah",
].join("\n");

test("bulk import: every row has an outcome; a repeated source shows existing candidates instead of new prospects (AC-023)", async () => {
  await rejectsWith(partner.importPartners(await manager(), { versionLabel: "B1", csv: B1, isSynthetic: true }), "forbidden");
  await fieldError(partner.importPartners(await officer(), { versionLabel: "B0", csv: "nama,jenis\nPT X,tenant\n", isSynthetic: true }), "csv", "validation.csv_columns");
  const before = await n("SELECT count(*) AS n FROM organization");
  const report = await partner.importPartners(await officer(), { versionLabel: "B1", csv: B1, isSynthetic: true });
  assert.deepEqual([report.repeated, report.rows], [false, { total: 7, created: 2, matched: 1, duplicate: 1, quarantined: 3 }]);
  assert.equal(await n("SELECT count(*) AS n FROM organization"), before + 2);
  assert.deepEqual(report.quarantined.map((q) => [q.rowNo, q.reason]), [[4, "name_missing"], [5, "kind_unknown"], [7, "category_unknown"]]);
  // The company already on record is shown as a candidate. It is not touched and not duplicated.
  assert.deepEqual(report.candidates.map((c) => [c.rowNo, c.existing.name, c.existing.lifecycle]), [[6, "PT Brand Uji Satu (simulasi)", "registered"]]);
  assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND outcome = 'pending'", [report.batchId]), 0);
  const roti = await one("SELECT o.id, o.lifecycle, o.origin, o.is_synthetic, (SELECT count(*)::int FROM brand b WHERE b.organization_id = o.id) AS brands FROM organization o WHERE o.name = 'PT Roti Sintetis Jaya'");
  assert.deepEqual([roti.lifecycle, roti.origin, roti.is_synthetic, roti.brands], ["prospect", "import", true, 1]);
  // The source key is kept on the record.
  assert.deepEqual((await partner.getPartner(await officer(), roti.id)).sources.map((s) => [s.source, s.externalKey]), [["partner-upload", "EXT-1"]]);

  // B1 again, same label: nothing happens.
  const same = await partner.importPartners(await officer(), { versionLabel: "B1", csv: B1, isSynthetic: true });
  assert.deepEqual([same.repeated, same.batchId, same.rows], [true, report.batchId, report.rows]);
  assert.equal(await n("SELECT count(*) AS n FROM organization"), before + 2);
  // Changed content under the used label is refused.
  await rejectsWith(partner.importPartners(await officer(), { versionLabel: "B1", csv: `${B1}\nPT Tambahan Sintetis,tenant,,,EXT-9,`, isSynthetic: true }), "batch_changed");
  // The same source brought in under a new label: every known company comes back as a candidate, no prospect is created.
  const relabel = await partner.importPartners(await officer(), { versionLabel: "B1-ulang", csv: B1, isSynthetic: true });
  assert.deepEqual(relabel.rows, { total: 7, created: 0, matched: 3, duplicate: 1, quarantined: 3 });
  assert.deepEqual(relabel.candidates.map((c) => c.existing.name).sort(), ["PT Brand Uji Satu (simulasi)", "PT Laundri Sintetis", "PT Roti Sintetis Jaya"]);
  assert.equal(await n("SELECT count(*) AS n FROM organization"), before + 2);
  assert.equal(await n("SELECT count(*) AS n FROM brand WHERE name = 'Roti Uji'"), 1);
});

test("a prospect becomes registered when its own account is accepted, never by NFR alone", async () => {
  const laundri = await one("SELECT id FROM organization WHERE name = 'PT Laundri Sintetis'");
  await fieldError(partner.setPartnerLifecycle(await officer(), laundri.id, { lifecycle: "registered", reason: "Uji: belum ada akun" }), "lifecycle", "validation.lifecycle_registered");
  // The company finds itself during onboarding and asks to join; the Officer accepts the claim.
  const { email, actor } = await newVerifiedAccount("tenant", "laundri");
  const candidates = await platform.searchOrganizations(actor, "laundri sintetis");
  assert.deepEqual(candidates.map((c) => c.id), [laundri.id]);
  await platform.saveOrganizationStep(actor, { mode: "existing", organizationId: laundri.id, evidenceNote: "Uji: surat kuasa dari direksi PT Laundri Sintetis." });
  await platform.saveProfileStep(actor, { businessType: "other_service", scale: "regional", contactPhone: "+62 21 5550 0777", primaryBrand: "Laundri Uji" });
  await platform.completeOnboarding(actor);
  assert.equal((await one("SELECT lifecycle FROM organization WHERE id = $1", [laundri.id])).lifecycle, "prospect", "still a prospect while the claim waits");
  const claim = await one("SELECT id FROM claim WHERE organization_id = $1 AND status = 'submitted'", [laundri.id]);
  await platform.reviewClaim(await officer(), claim.id, { decision: "accept", reason: "Uji: bukti sesuai." });
  const pic = await actorOf(email, PASSWORD);
  assert.deepEqual([(await one("SELECT lifecycle FROM organization WHERE id = $1", [laundri.id])).lifecycle, pic.organizationId, pic.isPic], ["registered", laundri.id, true]);
  // From now on the brands are the company's own: the Officer who kept them as prospect data may no longer edit them.
  await rejectsWith(partner.createBrand(await officer(), laundri.id, { name: "Laundri Titipan", category: "other_service" }), "forbidden");
  assert.ok((await partner.createBrand(pic, laundri.id, { name: "Laundri Uji", category: "other_service" })).id);
  await partner.setPartnerLifecycle(await officer(), laundri.id, { lifecycle: "active", reason: "Uji: sudah bekerja sama" });
  const history = await one("SELECT old_value, new_value, reason FROM change_history WHERE object_type = 'organization' AND object_id = $1 AND field = 'lifecycle'", [laundri.id]);
  assert.deepEqual([history.old_value, history.new_value, history.reason], ["registered", "active", "Uji: sudah bekerja sama"]);
});

test("one company, several brands and formats; another company's are never shown (AC-024)", async () => {
  const [t1, t2] = [await tenant1(), await tenant2()];
  const mine = await partner.listBrands(t1, t1.organizationId);
  assert.deepEqual(mine.map((b) => [b.name, b.category, b.formats.map((f) => f.name)]), [["Brand Uji", "food_beverage", ["Booth", "Café"]], ["Brand Uji Express", "convenience_store", ["Kios"]]]);
  assert.ok(mine.every((b) => b.organizationId === t1.organizationId && b.isSynthetic));
  // Filter by format: Booth carries its own brief, Café its own.
  const booth = mine[0].formats.find((f) => f.name === "Booth");
  assert.deepEqual([booth.brief.confirmedVersion, booth.brief.hasDraft], [1, false]);
  // Tenant 2 cannot list, open or change anything of tenant 1. "Not found" and "not yours" look the same from outside.
  await rejectsWith(partner.listBrands(t2, t1.organizationId), "forbidden");
  await rejectsWith(partner.getBrand(t2, BRAND.uji), "not_found");
  await rejectsWith(partner.getFormatBriefs(t2, FORMAT.booth), "not_found");
  await rejectsWith(partner.getBrand(t2, "00000000-0000-4000-8000-00000000ffff"), "not_found");
  await rejectsWith(partner.createBrand(t2, t1.organizationId, { name: "Brand Selundupan", category: "food_beverage" }), "forbidden");
  await rejectsWith(partner.updateBrand(t2, BRAND.uji, { name: "Diambil alih", category: "food_beverage" }), "forbidden");
  await rejectsWith(partner.createFormat(t2, BRAND.uji, { name: "Format Selundupan" }), "forbidden");
  await rejectsWith(partner.saveBriefDraft(t2, FORMAT.booth, { title: "Bukan milik saya", requirements: [] }), "forbidden");
  assert.deepEqual((await partner.listBrands(t2, t2.organizationId)).map((b) => b.name), ["Brand Uji Dua"]);
  // A dealer has no brands at all.
  await rejectsWith(partner.listBrands(await dealer1(), t1.organizationId), "forbidden");

  // The PIC adds a brand and a format. A name already used by the company is refused; another company may use it.
  const { id: brandId } = await partner.createBrand(t1, t1.organizationId, { name: "Brand Uji Drive", category: "auto_care", description: "Uji: merek ketiga" });
  await rejectsWith(partner.createBrand(t1, t1.organizationId, { name: "brand uji drive", category: "auto_care" }), "name_taken");
  assert.ok((await partner.createBrand(t2, t2.organizationId, { name: "Brand Uji Drive", category: "auto_care" })).id);
  const { id: formatId } = await partner.createFormat(t1, brandId, { name: "Drive-thru" });
  await rejectsWith(partner.createFormat(t1, brandId, { name: "drive-thru" }), "name_taken");
  await fieldError(partner.createBrand(t1, t1.organizationId, { name: "Brand Tanpa Kategori", category: "bukan-kategori" }), "category", "validation.required");
  await partner.updateFormat(t1, formatId, { name: "Drive-thru", archive: true });
  assert.deepEqual((await partner.getBrand(t1, brandId)).formats.map((f) => [f.name, f.status]), [["Drive-thru", "archived"]]);
  // NFR reads the tree of any tenant, and edits only a prospect's.
  assert.equal((await partner.listBrands(await officer(), t1.organizationId)).length, 3);
  await rejectsWith(partner.createBrand(await officer(), t1.organizationId, { name: "Brand Dari NFR", category: "food_beverage" }), "forbidden");
  const roti = await one("SELECT id FROM organization WHERE name = 'PT Roti Sintetis Jaya'");
  assert.ok((await partner.createBrand(await officer(), roti.id, { name: "Roti Uji Premium", category: "food_beverage" })).id);
});

test("strategic classification: Officer proposes, Manager decides; a rejection keeps its reason and every relation (AC-025)", async () => {
  const before = await partner.getBrand(await officer(), BRAND.uji);
  const briefs = await n("SELECT count(*) AS n FROM brief r JOIN business_format f ON f.id = r.format_id WHERE f.brand_id = $1", [BRAND.uji]);
  await rejectsWith(partner.proposeStrategic(await manager(), BRAND.uji, { reason: "Uji: manager mengusulkan sendiri" }), "forbidden");
  await rejectsWith(partner.proposeStrategic(await tenant1(), BRAND.uji, { reason: "Uji: tenant mengusulkan dirinya" }), "forbidden");
  await fieldError(partner.proposeStrategic(await officer(), BRAND.uji, { reason: "pendek" }), "reason", "validation.note");
  const { id } = await partner.proposeStrategic(await officer(), BRAND.uji, { reason: "Uji: jaringan nasional dan rekam jejak baik." });
  assert.equal((await partner.getBrand(await officer(), BRAND.uji)).strategic, "proposed");
  await rejectsWith(partner.proposeStrategic(await officer(), BRAND.uji, { reason: "Uji: usulan kedua saat yang pertama terbuka." }), "review_open");
  // The proposer does not decide, and neither does the tenant.
  await rejectsWith(partner.decideStrategic(await officer(), id, { decision: "approve", reason: "Uji: officer memutuskan" }), "forbidden");
  await rejectsWith(partner.decideStrategic(await tenant1(), id, { decision: "approve", reason: "Uji: tenant memutuskan" }), "forbidden");
  await fieldError(partner.decideStrategic(await manager(), id, { decision: "reject", reason: "" }), "reason", "validation.reason");
  await partner.decideStrategic(await manager(), id, { decision: "reject", reason: "Uji: bukti kinerja belum cukup." });
  await rejectsWith(partner.decideStrategic(await manager(), id, { decision: "approve", reason: "Uji: keputusan kedua" }), "claim_decided");

  const [review] = await partner.listReviews(await manager(), { status: "rejected", brandId: BRAND.uji });
  assert.deepEqual([review.status, review.reason, review.decisionReason, review.proposedBy, review.decidedBy], ["rejected", "Uji: jaringan nasional dan rekam jejak baik.", "Uji: bukti kinerja belum cukup.", "Officer Uji", "Manager Uji"]);
  // Nothing but the classification changed: brand, formats and briefs are all still there.
  const after = await partner.getBrand(await officer(), BRAND.uji);
  assert.equal(after.strategic, "none");
  assert.deepEqual([after.status, after.organizationId, after.formats.map((f) => [f.id, f.status, f.brief.confirmedVersion])], [before.status, before.organizationId, before.formats.map((f) => [f.id, f.status, f.brief.confirmedVersion])]);
  assert.equal(await n("SELECT count(*) AS n FROM brief r JOIN business_format f ON f.id = r.format_id WHERE f.brand_id = $1", [BRAND.uji]), briefs);
  // A later proposal can be approved; the earlier rejection stays on record.
  const second = await partner.proposeStrategic(await officer(), BRAND.uji, { reason: "Uji: bukti kinerja dua tahun dilampirkan." });
  await partner.decideStrategic(await manager(), second.id, { decision: "approve", reason: "Uji: bukti lengkap." });
  assert.equal((await partner.getBrand(await tenant1(), BRAND.uji)).strategic, "strategic");
  assert.deepEqual((await partner.listReviews(await officer(), { status: "all", brandId: BRAND.uji })).map((r) => r.status).sort(), ["approved", "rejected"]);
  assert.equal((await partner.listPartners(await officer(), { strategic: "strategic" })).items[0].name, "PT Brand Uji Satu (simulasi)");
});

test("requirements are explicit, per format, and electricity is never a mandatory minimum (AC-026)", async () => {
  const t1 = await tenant1();
  const cafeBefore = await partner.getFormatBriefs(t1, FORMAT.cafe);
  const brandBefore = await partner.getBrand(t1, BRAND.uji);
  const boothBefore = await partner.getFormatBriefs(t1, FORMAT.booth);
  assert.deepEqual(boothBefore.confirmed.requirements.map((r) => [r.criterion, r.operator, r.value.value, r.kind]), [["size_m2", "min", 6, "mandatory"], ["annual_rent", "max", 60_000_000, "mandatory"], ["electricity_w", "min", 2200, "preference"]]);
  // Validation: unknown criterion, mandatory electricity, inverted range, zero, wrong operator, the same criterion twice.
  const bad = (requirements) => partner.saveBriefDraft(t1, FORMAT.booth, { title: "Kebutuhan Booth v2", requirements });
  await fieldError(bad([req("jumlah_kursi", "min", { value: 10 })]), "jumlah_kursi", "validation.criterion");
  await fieldError(bad([req("electricity_w", "min", { value: 2200 }, "mandatory")]), "electricity_w", "validation.electricity_not_mandatory");
  await fieldError(bad([req("size_m2", "between", { min: 20, max: 10 }, "mandatory")]), "size_m2", "validation.requirement_range");
  await fieldError(bad([req("size_m2", "min", { value: 0 }, "mandatory")]), "size_m2", "validation.requirement_value");
  await fieldError(bad([req("annual_rent", "min", { value: 1 })]), "annual_rent", "validation.operator");
  await fieldError(bad([req("position", "equals", { value: "atap" })]), "position", "validation.requirement_value");
  await fieldError(bad([req("size_m2", "min", { value: 6 }), req("size_m2", "min", { value: 8 })]), "size_m2", "validation.invalid");
  assert.equal((await partner.getFormatBriefs(t1, FORMAT.booth)).draft, null, "a refused draft writes nothing");
  // The database refuses mandatory electricity too, whatever the application does.
  await assert.rejects(db.query("INSERT INTO requirement (brief_id, criterion, operator, value, kind) VALUES ($1, 'electricity_w', 'min', '{\"value\": 1}', 'mandatory')", [boothBefore.confirmed.id]), /check constraint/);

  // The Booth changes its preference. The confirmed version stays in force until the new one is confirmed.
  const draft = await partner.saveBriefDraft(t1, FORMAT.booth, { title: "Kebutuhan Booth v2", requirements: [req("size_m2", "between", { min: 8, max: 20 }, "mandatory"), req("city", "one_of", { values: ["Kota Simulasi"] }), req("annual_rent", "max", { value: 72_000_000 }, "mandatory")] });
  assert.equal(draft.versionNo, 2);
  const mid = await partner.getFormatBriefs(t1, FORMAT.booth);
  assert.deepEqual([mid.confirmed.versionNo, mid.draft.versionNo, mid.draft.status, mid.draft.completeness.missing], [1, 2, "draft", ["position"]]);
  assert.deepEqual((await partner.getConfirmedBrief(db, FORMAT.booth)).versionNo, 1);
  await partner.confirmBrief(t1, draft.id);
  const done = await partner.getFormatBriefs(t1, FORMAT.booth);
  assert.deepEqual([done.confirmed.versionNo, done.draft, done.history.map((h) => [h.versionNo, h.status])], [2, null, [[1, "superseded"]]]);
  // Café, the brand and its category are exactly as before: one format's brief touches nothing else.
  assert.deepEqual(await partner.getFormatBriefs(t1, FORMAT.cafe), cafeBefore);
  const brandAfter = await partner.getBrand(t1, BRAND.uji);
  assert.deepEqual([brandAfter.category, brandAfter.version, brandAfter.formats.find((f) => f.id === FORMAT.cafe)], [brandBefore.category, brandBefore.version, brandBefore.formats.find((f) => f.id === FORMAT.cafe)]);
  // Nothing in a brief is filled from where the brand operates: no unit, station or occupancy is referenced.
  const columns = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_name IN ('brief', 'requirement') AND column_name ~ '(unit|station|occup|history|inferred)'")).map((r) => r.column_name);
  assert.deepEqual(columns, []);
});

test("an Officer's draft is a draft until the tenant's PIC confirms it; private values stay with the tenant (AC-027)", async () => {
  const [o, m, t1] = [await officer(), await manager(), await tenant1()];
  // The Officer writes down what the tenant said about the Kios format.
  await fieldError(partner.saveBriefDraft(o, FORMAT.kios, { title: "Kebutuhan Kios", requirements: [req("annual_rent", "max", { value: 50_000_000 }, "mandatory")] }), "annual_rent", "validation.private_criterion");
  await fieldError(partner.saveBriefDraft(o, FORMAT.kios, { title: "Kebutuhan Kios", conveyedOn: "2099-01-01", requirements: [] }), "conveyedOn", "validation.date_future");
  const draft = await partner.saveBriefDraft(o, FORMAT.kios, { title: "Kebutuhan Kios", conveyedBy: "Tenant Uji 01", conveyedOn: new Date().toISOString().slice(0, 10), scopeNote: "Uji: disampaikan lewat rapat daring", requirements: [req("size_m2", "min", { value: 12 }, "mandatory"), req("position", "equals", { value: "outside" })] });
  const seen = await partner.getFormatBriefs(o, FORMAT.kios);
  assert.deepEqual([seen.draft.status, seen.draft.authoredRole, seen.draft.conveyedBy, seen.confirmed, seen.can.confirm, seen.can.enterPrivate], ["draft", "officer", "Tenant Uji 01", null, false, false]);
  // Matching reads the confirmed version only. Before the PIC confirms there is none.
  assert.equal(await partner.getConfirmedBrief(db, FORMAT.kios), null);
  // Neither the Officer nor a Manager can confirm on the tenant's behalf.
  await rejectsWith(partner.confirmBrief(o, draft.id), "forbidden");
  await rejectsWith(partner.confirmBrief(m, draft.id), "forbidden");
  await rejectsWith(partner.saveBriefDraft(m, FORMAT.kios, { title: "Draft manager", requirements: [] }), "forbidden");
  // The PIC is told a draft waits, adds a private ceiling, and confirms.
  assert.equal(await n("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = 'notification.brief_draft'", [t1.accountId]), 1);
  await partner.saveBriefDraft(t1, FORMAT.kios, { title: "Kebutuhan Kios", conveyedBy: "Tenant Uji 01", requirements: [req("size_m2", "min", { value: 12 }, "mandatory"), req("position", "equals", { value: "outside" }), req("annual_rent", "max", { value: 48_000_000 }, "mandatory")] });
  // The Officer edits the draft again: the private requirement is neither visible to nor removed by the Officer.
  await partner.saveBriefDraft(o, FORMAT.kios, { title: "Kebutuhan Kios (rev)", conveyedBy: "Tenant Uji 01", requirements: [req("size_m2", "min", { value: 14 }, "mandatory")] });
  const officerView = await partner.getFormatBriefs(o, FORMAT.kios);
  assert.deepEqual(officerView.draft.requirements.map((r) => [r.criterion, r.isPrivate, r.value]), [["size_m2", false, { value: 14 }], ["annual_rent", true, null]]);
  assert.ok(!JSON.stringify(officerView).includes("48000000"), "the amount never reaches an NFR reader");
  const confirmed = await partner.confirmBrief(t1, draft.id);
  assert.equal(confirmed.versionNo, 1);
  const tenantView = await partner.getFormatBriefs(t1, FORMAT.kios);
  assert.deepEqual([tenantView.confirmed.status, tenantView.confirmed.authoredRole, tenantView.confirmed.confirmedBy, tenantView.confirmed.title], ["confirmed", "officer", "Tenant Uji 01", "Kebutuhan Kios (rev)"]);
  assert.deepEqual(tenantView.confirmed.requirements.find((r) => r.criterion === "annual_rent").value, { value: 48_000_000 });
  // The confirmed version is the one matching will use; the engine reads it through one door.
  const forMatching = await partner.getConfirmedBrief(db, FORMAT.kios);
  assert.deepEqual([forMatching.versionNo, forMatching.requirements.map((r) => r.criterion)], [1, ["size_m2", "annual_rent"]]);
  // The audit trail names the criteria, never their values.
  const audits = JSON.stringify((await db.query("SELECT metadata FROM audit_event WHERE action LIKE 'brief.%' AND object_id = $1", [draft.id])).map((r) => r.metadata));
  assert.ok(audits.includes("annual_rent") && !audits.includes("48000000"));
  await rejectsWith(partner.confirmBrief(t1, draft.id), "brief_state");
  // A brief with no requirement cannot be confirmed.
  const empty = await partner.saveBriefDraft(t1, FORMAT.kios, { title: "Kosong", requirements: [] });
  await rejectsWith(partner.confirmBrief(t1, empty.id), "brief_incomplete");
  // Withdrawing (G03): the PIC revokes the confirmed version with a reason. No brief is in force afterwards; the version stays readable.
  await rejectsWith(partner.revokeBrief(o, draft.id, { reason: "Uji: officer mencabut" }), "forbidden");
  await partner.revokeBrief(t1, draft.id, { reason: "Uji: rencana ekspansi ditunda." });
  assert.equal(await partner.getConfirmedBrief(db, FORMAT.kios), null);
  const end = await partner.getFormatBriefs(t1, FORMAT.kios);
  assert.deepEqual([end.confirmed, end.history.map((h) => [h.versionNo, h.status, h.revokeReason])], [null, [[1, "revoked", "Uji: rencana ekspansi ditunda."]]]);
  // The Officer may drop the empty draft it could have written; a member who is not PIC could not confirm either.
  await partner.revokeBrief(o, empty.id, { reason: "Uji: draft kosong dibuang" });
});

test("a merge moves relations and records them; undoing it restores exactly those (AC-033)", async () => {
  const o = await officer();
  const a = await partner.createProspect(o, { name: "PT Donat Sintetis", kind: "corporate_tenant" });
  const b = await partner.createProspect(o, { name: "PT Donat Sintetis Indonesia", kind: "corporate_tenant", confirmDistinct: true });
  const brandOf = async (org, name) => (await partner.createBrand(o, org, { name, category: "food_beverage" })).id;
  const [keep, moved, clash] = [await brandOf(a.id, "Donat Uji"), await brandOf(b.id, "Donat Uji Mini"), await brandOf(b.id, "Donat Uji")];
  const format = await partner.createFormat(o, moved, { name: "Gerobak" });
  await partner.saveBriefDraft(o, format.id, { title: "Kebutuhan Gerobak", requirements: [req("size_m2", "min", { value: 4 }, "mandatory")] });
  await db.query("INSERT INTO identity_crosswalk (source, object_type, external_key, object_id) VALUES ('partner-upload', 'partner', 'EXT-DONAT', $1)", [b.id]);

  // The Officer reads the impact first: what moves, what stays, what blocks.
  const impact = await partner.previewMerge(o, a.id, b.id);
  assert.deepEqual([impact.brands.map((x) => [x.name, x.conflict]), impact.formats, impact.briefs, impact.sourceKeys, impact.blockers], [[["Donat Uji", true], ["Donat Uji Mini", false]], 1, 1, 1, []]);
  await rejectsWith(partner.mergePartners(await manager(), { survivorId: a.id, mergedId: b.id, reason: "Uji: manager menggabung" }), "forbidden");
  await rejectsWith(partner.mergePartners(o, { survivorId: a.id, mergedId: a.id, reason: "Uji: digabung ke diri sendiri" }), "merge_invalid");
  // A company with signed-in members is never merged away: accounts, PIC and mandates belong to people.
  const t1 = await tenant1();
  await rejectsWith(partner.mergePartners(o, { survivorId: a.id, mergedId: t1.organizationId, reason: "Uji: menggabung perusahaan beranggota" }), "merge_invalid");
  const dealerOrg = await one("SELECT id FROM organization WHERE kind = 'dealer' AND lifecycle = 'prospect' LIMIT 1");
  await rejectsWith(partner.mergePartners(o, { survivorId: a.id, mergedId: dealerOrg.id, reason: "Uji: jenis berbeda" }), "merge_invalid");

  const { mergeId } = await partner.mergePartners(o, { survivorId: a.id, mergedId: b.id, reason: "Uji: dua catatan untuk satu perusahaan." });
  const merged = await partner.getPartner(o, b.id);
  assert.deepEqual([merged.lifecycle, merged.mergedInto.id, merged.sources.length], ["merged", a.id, 0]);
  const survivor = await partner.getPartner(o, a.id);
  assert.deepEqual([survivor.brands, survivor.sources.map((s) => s.externalKey), survivor.merges[0].role, survivor.merges[0].status], [2, ["EXT-DONAT"], "survivor", "merged"]);
  // The brand whose name clashed stayed where it was; nothing was overwritten or deleted.
  assert.deepEqual((await db.query("SELECT id, organization_id FROM brand WHERE id = ANY($1::uuid[]) ORDER BY name", [[keep, moved, clash]])).map((r) => [r.id, r.organization_id]).sort(), [[keep, a.id], [moved, a.id], [clash, b.id]].sort());
  assert.equal((await partner.getFormatBriefs(o, format.id)).organization.id, a.id, "the brief followed its brand");
  // The merged record is out of the default list and out of onboarding search, and cannot be edited.
  assert.ok(!(await partner.listPartners(o, { search: "donat sintetis" })).items.some((p) => p.id === b.id));
  assert.ok((await partner.listPartners(o, { lifecycle: "merged" })).items.some((p) => p.id === b.id));
  await rejectsWith(partner.createBrand(o, b.id, { name: "Donat Baru", category: "food_beverage" }), "merge_state");
  await rejectsWith(partner.mergePartners(o, { survivorId: a.id, mergedId: b.id, reason: "Uji: digabung dua kali" }), "merge_invalid");

  // Something new happens on the survivor after the merge.
  const later = await brandOf(a.id, "Donat Uji Baru");
  // Undoing needs the impact to have been read, and a reason.
  const revert = await partner.previewRevert(o, mergeId);
  assert.deepEqual([revert.brandsReturning.map((x) => x.name), revert.sourceKeysReturning, revert.blockers], [["Donat Uji Mini"], 1, []]);
  await fieldError(partner.revertMerge(o, mergeId, { reason: "Uji: dibatalkan tanpa membaca dampak", impactReviewed: false }), "impactReviewed", "validation.impact_reviewed");
  await partner.revertMerge(o, mergeId, { reason: "Uji: ternyata dua perusahaan berbeda.", impactReviewed: true });
  const restored = await partner.getPartner(o, b.id);
  assert.deepEqual([restored.lifecycle, restored.mergedInto, restored.brands, restored.sources.map((s) => s.externalKey)], ["prospect", null, 2, ["EXT-DONAT"]]);
  assert.deepEqual([restored.merges[0].status, restored.merges[0].revertReason], ["reverted", "Uji: ternyata dua perusahaan berbeda."]);
  // Exactly what the merge moved went back. What was created on the survivor afterwards stays with the survivor.
  assert.deepEqual((await db.query("SELECT id, organization_id FROM brand WHERE id = ANY($1::uuid[])", [[keep, moved, clash, later]])).map((r) => [r.id, r.organization_id]).sort(), [[keep, a.id], [moved, b.id], [clash, b.id], [later, a.id]].sort());
  assert.equal((await partner.getFormatBriefs(o, format.id)).organization.id, b.id);
  await rejectsWith(partner.revertMerge(o, mergeId, { reason: "Uji: dibatalkan dua kali", impactReviewed: true }), "merge_state");
  // Both steps are in the history of the record and in the audit trail.
  const history = await db.query("SELECT change_kind, new_value FROM change_history WHERE object_type = 'organization' AND object_id = $1 AND field = 'lifecycle' ORDER BY recorded_at", [b.id]);
  assert.deepEqual(history.map((h) => [h.change_kind, h.new_value]), [["merge", "merged"], ["revert", "prospect"]]);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action IN ('partner.merge', 'partner.merge_revert') AND metadata->>'mergeId' = $1", [mergeId]), 2);
});
