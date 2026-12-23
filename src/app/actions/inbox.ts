"use server";
import { redirect } from "next/navigation";
import { field, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import { addParticipant, closeThread, completeFile, FILE_MAX_BYTES, markRead, openThread, postMessage, receiveContent, registerFile, removeParticipant } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/** Server Actions of M4: conversations of an opportunity. A message never changes a status. */

export async function startThread(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["subject", "body"], async (actor, v, ctx) => {
    id = (await openThread(actor, { opportunity: field(form, "opportunityId"), participants: form.getAll("participants").map(String).filter(Boolean), subject: v.subject || undefined, body: v.body || undefined }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/inbox/${id}`);
  return state;
}

export async function sendMessage(_p: FormState, form: FormData): Promise<FormState> {
  const state = await runAction(form, ["body"], async (actor, v, ctx) => {
    const upload = form.get("attachment");
    let file: string | undefined;
    if (upload instanceof File && upload.size > 0) {
      if (upload.size > FILE_MAX_BYTES) throw new AppError("file_rejected", { detail: "size", fieldErrors: { attachment: "validation.file_size" } });
      // The same three steps as the API: announce, content, confirm. The content is checked against its declared type.
      const announced = await registerFile(actor, { name: upload.name.slice(0, 200), mediaType: upload.type || "application/octet-stream", size: upload.size, purpose: "message_attachment" }, ctx);
      await receiveContent(actor, announced.id, Buffer.from(await upload.arrayBuffer()), ctx);
      await completeFile(actor, announced.id, ctx);
      file = announced.id;
    }
    const thread = field(form, "threadId");
    await postMessage(actor, thread, { body: v.body, file }, ctx);
    await markRead(actor, thread, ctx);
  });
  // The box is emptied after a message went out.
  return state.ok ? { ...state, values: {} } : state;
}

export async function readThread(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx) => { await markRead(actor, field(form, "threadId"), ctx); });
}

export async function inviteParticipant(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["account"], async (actor, v, ctx, t) => {
    await addParticipant(actor, field(form, "threadId"), { account: v.account }, ctx);
    return t("inbox.participant_added");
  });
}

export async function dropParticipant(_p: FormState, form: FormData): Promise<FormState> {
  const self = field(form, "self") === "true";
  const state = await runAction(form, [], async (actor, _v, ctx, t) => {
    await removeParticipant(actor, field(form, "threadId"), { account: field(form, "account") }, ctx);
    return t("inbox.participant_removed");
  });
  if (state.ok && self) redirect("/dashboard/inbox");
  return state;
}

export async function closeThreadAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await closeThread(actor, field(form, "threadId"), ctx);
    return t("inbox.closed_done");
  });
}
