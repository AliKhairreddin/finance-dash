import assert from "node:assert/strict";
import test from "node:test";
import { handleTopUpTelegram, handlePublicTopUps, refreshTopUpButtons, sendTopUpNotification, testWagnerNotice, topUpSetup } from "./topUps";
import { validatePaymentDetails } from "./topUpDrafts";
const id = "request-abc";
const env = { CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "service", AUTH_SESSION_SECRET: "signature-test-secret", TELEGRAM_BOT_TOKEN: "test-token", TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "111", "Ali M": "222", Amin: "333", OtherAdmin: "444" }), TOPUP_TELEGRAM_CHAT_ID: "-5336756761", TOPUP_WAGNER_CHAT_ID: "-123", PUBLIC_APP_URL: "https://finance.test" } as unknown as WorkerEnv;
const pending = { _id: id, version: 1, telegramMessageId: 7, status: "pending", draftStatus: "awaiting_approval", number: 10, entity: "dn", priority: "Urgent", companyName: "Example", team: "Cognitive", member: "Member", amount: 100, currency: "USD", openBalance: -20, lastThreeDaysSpend: 10, expectedThreeDaysSpend: 20, paymentMethod: "Bank Transfer", commission: "3%", createdAt: "2026-10-22T12:00:00Z", contentType: "application/pdf", documentId: "document", fileName: "invoice.pdf" };
function callback(user: number, action = "approve", version = 1, chat = -5336756761) { return { callback_query: { id: "callback-1", data: `tu:${action}:${id}:${version}`, from: { id: user }, message: { message_id: 7, chat: { id: chat } } } }; }
async function mocked(run: (calls: { path: string; body: any }[]) => Promise<void>, record: any = pending, deletedSnapshot: any = null, membership: Record<string, unknown> | "unavailable" = { status: "member" }, privateResponse?: () => Response) {
  const original = globalThis.fetch; const calls: { path: string; body: any }[] = [];
  globalThis.fetch = async (input, init) => { const url = String(input), body = JSON.parse(String(init?.body)); const path = url.includes("api.telegram.org") ? url.split("/").at(-1)! : body.path; calls.push({ path, body });
    if (path === "getChatMember") return membership === "unavailable"
      ? Response.json({ ok: false, error_code: 429, parameters: { retry_after: 30 } }, { status: 429 })
      : Response.json({ ok: true, result: { user: { id: body.user_id, is_bot: false, first_name: "Group member" }, ...membership } });
    const args = Array.isArray(body.args) ? body.args[0] : body.args;
    if (path === "topUps:claimPaymentNotice" || path === "topUps:finishPaymentNotice") {
      const claimed = record.paymentNotice?.state === "pending";
      if (path === "topUps:claimPaymentNotice" && claimed) record.paymentNotice = { state: "attempted", token: args.token };
      if (path === "topUps:finishPaymentNotice" && record.paymentNotice?.token === args.token) record.paymentNotice = args.result;
      return Response.json({ status: "success", value: path === "topUps:claimPaymentNotice" ? claimed : null });
    }
    if (path === "sendMessage" && body.chat_id === "222") return privateResponse?.() ?? Response.json({ ok: true, result: { message_id: 12, chat: { id: 222, type: "private" } } });
    const adjustment = record?.adjustUserId === args?.userId && record?.adjustPromptId === args?.promptId ? record : null;
    return url.includes("api.telegram.org") ? Response.json({ ok: true, result: path === "sendMessage" ? { message_id: 8, chat: { id: Number(body.chat_id) } } : true }) : Response.json({ status: "success", value: path === "topUps:rateLimit" ? true : path === "topUps:get" ? record : path === "topUps:deletedNotification" ? deletedSnapshot : path === "topUps:findAdjustment" ? adjustment : path === "topUps:transition" ? { ...record, status: "approved" } : null }); };
  try { await run(calls); } finally { globalThis.fetch = original; }
}
test("approval edits the group card and sends one private payment alert to Ali M across draft updates", async () => {
  const approved = { ...pending, status: "approved", version: 2, approvedBy: "Amin", paymentNotice: { state: "pending" } };
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    approved.version = 3;
    await sendTopUpNotification(env, id as never, 3);
    const messages = calls.filter(c => c.path === "sendMessage");
    assert.equal(messages.length, 1);
    assert.equal(messages[0].body.chat_id, "222");
    assert.equal(messages[0].body.disable_notification, false);
    assert.match(messages[0].body.text, /Top-up #10 is awaiting payment\.\nExample · 100 USD\nApproved by Amin/);
    assert.match(messages[0].body.text, /tap Paid on request #10 in the Top-Up Request group/);
    assert.deepEqual(approved.paymentNotice, { state: "sent", messageId: 12 });
    assert.ok(calls.some(c => c.path === "editMessageText" && c.body.chat_id === env.TOPUP_TELEGRAM_CHAT_ID && c.body.message_id === 7));
  }, approved);
});
test("private alerts preserve blocked, throttled and uncertain Telegram results without posting in the group", async () => {
  for (const code of [403, 429, 500, 200]) {
    const approved = { ...pending, status: "approved", version: 2, telegramVersion: 2, paymentNotice: { state: "pending", retryAt: 0 } };
    const before = Date.now();
    await mocked(async calls => {
      await sendTopUpNotification(env, id as never, 2);
      assert.equal(approved.paymentNotice.state, code === 403 ? "blocked" : code === 429 ? "pending" : "attempted");
      if (code === 429) assert.ok(approved.paymentNotice.retryAt >= before + 600_000);
      else await sendTopUpNotification(env, id as never, 2);
      assert.deepEqual(calls.filter(c => c.path === "sendMessage").map(c => c.body.chat_id), ["222"]);
    }, approved, null, {}, () => code === 200
      ? Response.json({ ok: true, result: { message_id: 8, chat: { id: 111, type: "private" } } })
      : Response.json({ ok: false, error_code: code, parameters: { retry_after: 600 } }, { status: code }));
  }
});
test("the delivery test posts one labelled notice without accessing any payment", async () => {
  await mocked(async calls => {
    assert.deepEqual(await testWagnerNotice(env), { chatId: env.TOPUP_WAGNER_CHAT_ID, messageId: 8 });
    assert.deepEqual(calls.map(c => [c.path, c.body.chat_id, c.body.text]), [
      ["sendMessage", env.TOPUP_WAGNER_CHAT_ID, "Test: Wagner Paid notifications are live"]
    ]);
  });
});
test("a Wagner Paid transition sends a separate plain-text receipt and retries only missing deliveries", async () => {
  const paid = { ...pending, team: "Wagner", status: "paid", version: 3, wagnerPaidVersion: 3, amount: 1234.56 };
  for (const cardSent of [false, true]) for (const wagnerSent of [false, true]) {
    await mocked(async calls => {
      await sendTopUpNotification(env, id as never, 3);
      assert.equal(calls.filter(c => c.path === "editMessageText").length, cardSent ? 0 : 1);
      const notices = calls.filter(c => c.path === "sendMessage");
      assert.equal(notices.length, wagnerSent ? 0 : 1);
      if (!wagnerSent) {
        assert.deepEqual(notices[0].body, { chat_id: env.TOPUP_WAGNER_CHAT_ID, text: "✅ Wagner top-up #10 marked Paid\nExample\n1,234.56 USD", link_preview_options: { is_disabled: true } });
        assert.deepEqual(calls.find(c => c.path === "topUps:saveWagnerMessage")?.body.args[0], { serviceToken: "service", id, version: 3, messageId: 8 });
      }
    }, { ...paid, telegramVersion: cardSent ? 3 : 2, wagnerMessageId: wagnerSent ? 99 : undefined });
  }
  for (const patch of [{ wagnerPaidVersion: undefined }, { wagnerPaidVersion: 2 }, { deletedAt: "now" }, { status: "approved" }]) {
    await mocked(async calls => {
      await sendTopUpNotification(env, id as never, 3);
      assert.equal(calls.filter(c => c.body.chat_id === env.TOPUP_WAGNER_CHAT_ID).length, 0);
    }, { ...paid, ...patch });
  }
});
test("all group members can approve, including members without dashboard accounts", async () => {
  for (const [userId, username] of [[333, "Amin"], [222, "Ali M"], [111, "Ali"], [444, "OtherAdmin"], [999, "Group member (Telegram 999)"]] as const) {
    await mocked(async calls => {
      await handleTopUpTelegram(callback(userId), env);
      const transition = calls.find(c => c.path === "topUps:transition"); assert.ok(transition);
      assert.equal(calls.find(c => c.path === "answerCallbackQuery")!.body.show_alert, false);
      const args = transition.body.args[0]; assert.equal(args.actor, username); assert.equal(args.action, "approve");
      assert.deepEqual(calls.find(c => c.path === "getChatMember")!.body, { chat_id: env.TOPUP_TELEGRAM_CHAT_ID, user_id: userId });
    });
  }
});
test("existing pending cards receive Reject controls without messages or financial mutations", async () => {
  await mocked(async calls => {
    assert.equal(await refreshTopUpButtons(env, id as never, 1), true);
    assert.deepEqual(calls.map(c => c.path), ["topUps:get", "editMessageReplyMarkup"]);
    assert.equal(calls[1].body.message_id, 7);
    assert.equal(calls[1].body.reply_markup.inline_keyboard[0][2].callback_data, `tu:reject:${id}:1`);
  }, { ...pending, telegramVersion: 1 });
  for (const patch of [{ version: 2 }, { telegramVersion: 0 }, { status: "approved" }, { deletedAt: "now" }, { telegramMessageId: undefined }]) {
    await mocked(async calls => {
      assert.equal(await refreshTopUpButtons(env, id as never, 1), false);
      assert.deepEqual(calls.map(c => c.path), ["topUps:get"]);
    }, { ...pending, telegramVersion: 1, ...patch });
  }
});
test("callbacks from other groups, private chats or forwarded cards cannot act", async () => {
  await mocked(async calls => {
    for (const action of ["approve", "adjust", "reject", "paid"]) {
      for (const user of [111, 222, 333, 999]) for (const chat of [-123, user]) await handleTopUpTelegram(callback(user, action, 1, chat), env);
    }
    const forwarded = callback(999); forwarded.callback_query.message.message_id = 8;
    await handleTopUpTelegram(forwarded, env);
    assert.equal(calls.filter(c => c.path === "topUps:transition" || c.path === "topUps:adjustmentPrompt" || c.path === "sendMessage").length, 0);
    assert.equal(calls.filter(c => c.path === "getChatMember").length, 1);
    assert.match(calls[0].body.text, /Top-Up Request group/);
    assert.match(calls.at(-1)!.body.text, /out of date/);
  });
});
test("former members and unverifiable identities cannot use approval controls", async () => {
  for (const membership of [{ status: "left" }, { status: "kicked" }, { status: "restricted", is_member: false }, { status: "unknown" }, { status: "member", user: { id: 123 } }, { status: "member", user: { id: 999, is_bot: true } }, "unavailable"] as const) {
    await mocked(async calls => {
      for (const action of ["approve", "adjust", "reject"]) {
        const spoofed = callback(999, action); Object.assign(spoofed.callback_query.from, { username: "Amin", first_name: "Ali" });
        await handleTopUpTelegram(spoofed, env);
      }
      assert.equal(calls.filter(c => c.path.startsWith("topUps:")).length, 0);
      assert.equal(calls.filter(c => c.path === "getChatMember").length, 3, "No membership retries after a rate limit");
      assert.ok(calls.filter(c => c.path === "answerCallbackQuery").every(c => c.body.show_alert));
    }, pending, null, membership);
  }
});
test("current members of every Telegram role can reject without being dashboard users", async () => {
  for (const membership of [{ status: "creator" }, { status: "administrator" }, { status: "member" }, { status: "restricted", is_member: true }]) {
    await mocked(async calls => {
      await handleTopUpTelegram(callback(999, "reject"), { ...env, TELEGRAM_AUTH_USERS_JSON: "" });
      const args = calls.find(c => c.path === "topUps:transition")!.body.args[0];
      assert.equal(args.actor, "Group member (Telegram 999)"); assert.equal(args.action, "reject");
    }, pending, null, membership);
  }
});
test("invalid or bot identities cannot start an approval", async () => {
  await mocked(async calls => {
    for (const user of [0, -1, 1.5, NaN]) await handleTopUpTelegram(callback(user), env);
    const bot = callback(999); Object.assign(bot.callback_query.from, { is_bot: true });
    await handleTopUpTelegram(bot, env);
    assert.ok(calls.every(c => c.path === "answerCallbackQuery" && c.body.show_alert));
  });
});
test("only Ali M can confirm paid, and stale message versions cannot act", async () => {
  await mocked(async calls => { for (const user of [111, 333, 444, 999]) {
      const spoofed = callback(user, "paid", 2); Object.assign(spoofed.callback_query.from, { username: "Ali M" });
      await handleTopUpTelegram(spoofed, env);
    }
    assert.ok(calls.every(c => c.path === "answerCallbackQuery" && c.body.show_alert && c.body.text.includes("Only Ali M")));
    await handleTopUpTelegram(callback(222, "paid", 1), env); assert.equal(calls.filter(c => c.path === "topUps:transition").length, 0);
    await handleTopUpTelegram(callback(222, "paid", 2), env); assert.equal(calls.filter(c => c.path === "topUps:transition").length, 1);
  }, { ...pending, version: 2, status: "approved" });
});
test("each approver adjusts by replying to the original card with no extra group prompt", async () => {
  for (const userId of [333, 222, 111, 444, 999]) {
    await mocked(async calls => {
      await handleTopUpTelegram(callback(userId, "adjust"), env);
      assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
      const toast = calls.find(c => c.path === "answerCallbackQuery")!.body;
      assert.match(toast.text, /Reply to this request/); assert.equal(toast.show_alert, false);
      assert.equal(calls.filter(c => c.path === "topUps:transition").length, 0);
      const args = calls.find(c => c.path === "topUps:adjustmentPrompt")!.body.args[0];
      assert.equal(args.userId, String(userId)); assert.equal(args.promptId, 7); assert.equal(args.version, 1);
    });
  }
});
function amountReply(userId: number, text = "120.50", chat = -5336756761) { return { message: { chat: { id: chat }, from: { id: userId }, text, reply_to_message: { message_id: 7 } } }; }
test("amount replies record the actual approver in the dashboard audit trail", async () => {
  for (const [userId, username] of [[333, "Amin"], [222, "Ali M"], [111, "Ali"], [444, "OtherAdmin"], [999, "Group member (Telegram 999)"]] as const) {
    await mocked(async calls => {
      await handleTopUpTelegram(amountReply(userId), env);
      const lookup = calls.find(c => c.path === "topUps:findAdjustment")!.body.args[0]; assert.equal(lookup.userId, String(userId)); assert.equal(lookup.promptId, 7);
      const args = calls.find(c => c.path === "topUps:transition")!.body.args[0];
      assert.equal(args.actor, username); assert.equal(args.action, "adjust"); assert.equal(args.amount, 120.50); assert.equal(args.version, 1);
    }, { ...pending, adjustUserId: String(userId), adjustPromptId: 7 });
  }
});
test("leaving the group revokes a pending amount adjustment, including for configured approvers", async () => {
  for (const userId of [333, 999]) await mocked(async calls => {
    await handleTopUpTelegram(amountReply(userId), env);
    assert.deepEqual(calls.map(c => c.path), ["topUps:findAdjustment", "getChatMember"]);
  }, { ...pending, adjustUserId: String(userId), adjustPromptId: 7 }, null, { status: "left" });
});
test("anonymous group replies cannot adjust a request under another identity", async () => {
  await mocked(async calls => {
    const reply = amountReply(333); Object.assign(reply.message, { sender_chat: { id: -5336756761 } });
    await handleTopUpTelegram(reply, env);
    assert.equal(calls.length, 0);
  }, { ...pending, adjustUserId: "333", adjustPromptId: 7 });
});
test("another approver cannot answer someone else's amount prompt", async () => {
  await mocked(async calls => {
    for (const userId of [111, 222, 444, 999]) await handleTopUpTelegram(amountReply(userId), env);
    await handleTopUpTelegram(amountReply(333, "120.50", -123), env);
    assert.equal(calls.filter(c => c.path === "topUps:transition").length, 0);
    await handleTopUpTelegram(amountReply(333), env);
    assert.equal(calls.filter(c => c.path === "topUps:transition").length, 1);
  }, { ...pending, adjustUserId: "333", adjustPromptId: 7 });
});
test("all approvers still reject stale request buttons", async () => {
  await mocked(async calls => {
    for (const userId of [111, 222, 333, 444, 999]) for (const action of ["approve", "adjust", "reject"]) await handleTopUpTelegram(callback(userId, action), env);
    assert.equal(calls.filter(c => c.path === "topUps:transition" || c.path === "topUps:adjustmentPrompt" || c.path === "sendMessage").length, 0);
    assert.ok(calls.filter(c => c.path === "answerCallbackQuery").every(c => c.body.text.includes("out of date")));
  }, { ...pending, version: 2 });
});
test("notifications use real ID mentions, expiring invoice links and stage-specific buttons", async () => {
  await mocked(async calls => { await sendTopUpNotification(env, id as never, 1); const sent = calls.find(c => c.path === "editMessageText")!.body;
    assert.equal(sent.chat_id, "-5336756761"); assert.match(sent.text, /For approval: <a href="tg:\/\/user\?id=333">@AminGhossein<\/a>/); assert.match(sent.text, /expires=\d+&amp;token=[a-f0-9]{64}/); assert.match(sent.text, /View Invoice \(pdf link\)/);
    assert.doesNotMatch(sent.text, /Approved by|Payment contact|📝 Notes:/);
    assert.deepEqual(sent.reply_markup.inline_keyboard[0].map((b: any) => b.text), ["Approve", "Adjust amount", "Reject"]);
  });
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    const sent = calls.find(c => c.path === "editMessageText")!.body;
    assert.match(sent.text, /Status: Approved\n✅ Approved by Amin\nPayment contact: <a href="tg:\/\/user\?id=222">@AliMUser<\/a>/);
    assert.equal(sent.reply_markup.inline_keyboard[0][0].text, "Paid");
  }, { ...pending, version: 2, status: "approved", approvedBy: "Amin" });
});
test("new and updated request cards show the submitted note as plain multiline text", async () => {
  const notes = "Please split A & B.\nKeep <invoice> attached.";
  for (const currency of ["USD", "USDC"]) {
    for (const telegramMessageId of [undefined, 7]) {
      await mocked(async calls => {
        await sendTopUpNotification(env, id as never, 1);
        const method = telegramMessageId ? "editMessageText" : "sendMessage";
        const card = calls.find(call => call.path === method)!.body;
        assert.equal(card.parse_mode, "HTML");
        assert.match(card.text, /📝 Notes: Please split A &amp; B\.\nKeep &lt;invoice&gt; attached\./);
        assert.equal(card.text.split("📝 Notes:").length, 2);
      }, { ...pending, currency, notes, telegramMessageId });
    }
  }
});

test("a maximum-length note fits the Telegram card and links to the full request", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 1);
    const card = calls.find(call => call.path === "editMessageText")!.body;
    assert.match(card.text, /📝 Notes: (&amp;😀)+/);
    assert.ok(card.text.includes(`<a href="https://finance.test/?page=top-ups&amp;topUpRequest=${id}">Read full note</a>`));
    const visible = card.text.replace(/<[^>]+>/g, "").replaceAll("&amp;", "&");
    assert.equal(Array.from(visible).length, 4096);
    assert.equal(card.reply_markup.inline_keyboard[0][0].text, "Paid");
    assert.match(visible, /Approved by Amin/);
  }, { ...pending, status: "approved", approvedBy: "Amin", draftStatus: "needs_review", notes: "&😀".repeat(300) + "&".repeat(3100) });
});

test("paid purchase cards keep the original approver and escape their Telegram display name", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 3);
    const sent = calls.find(c => c.path === "editMessageText")!.body;
    assert.match(sent.text, /Paid Purchase Request/);
    assert.match(sent.text, /Status: Paid\n✅ Approved by Lee &amp; Jo &lt;team&gt; \(Telegram 999\)\nPayment contact:/);
    assert.deepEqual(sent.reply_markup.inline_keyboard, []);
  }, { ...pending, currency: "USDC", walletAddress: "wallet", version: 3, status: "paid", approvedBy: "Lee & Jo <team> (Telegram 999)", paidBy: "Ali M" });
});
test("public submission rejects cross-origin writes and unsigned invoice access without touching storage", async () => {
  await mocked(async calls => { const cross = await handlePublicTopUps(new Request("https://finance.test/api/public/top-ups", { method: "POST", headers: { Origin: "https://evil.test" } }), env); assert.equal(cross?.status, 403);
    const unsigned = await handlePublicTopUps(new Request(`https://finance.test/api/public/top-ups/${id}/invoice`), env); assert.equal(unsigned?.status, 403); assert.equal(calls.length, 0);
  });
});
test("invoice payment extraction rejects missing or nonfinite fields and normalizes IBAN", () => {
  const details = { payerEntity: "dn", beneficiary: "Example", iban: "BE68 5390 0754 7034", bic: "", reference: "INV-1", amount: 100, currency: "USD", notes: "" };
  assert.equal(validatePaymentDetails(details).iban, "BE68539007547034"); assert.throws(() => validatePaymentDetails({ ...details, amount: Infinity })); assert.throws(() => validatePaymentDetails({ ...details, iban: null }));
});

test("deleting a request silently removes buttons and rejects callback actions", async () => {
  const removed = { ...pending, deletedAt: "2026-10-22T14:00:00Z", deletedBy: "Ali <admin>", version: 2 };
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
    assert.deepEqual(calls.find(c => c.path === "editMessageReplyMarkup")!.body.reply_markup.inline_keyboard, []);
    for (const action of ["approve", "adjust", "paid"]) await handleTopUpTelegram(callback(action === "paid" ? 222 : 333, action, 2), env);
    assert.equal(calls.filter(c => c.path === "topUps:transition" || c.path === "topUps:adjustmentPrompt").length, 0);
  }, removed);
});
test("a rapid restore skips the old deletion job without messaging or removing restored buttons", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
    assert.equal(calls.filter(c => c.path === "editMessageReplyMarkup").length, 0);
  }, { ...pending, version: 3 }, { ...pending, version: 2, deletedAt: "2026-10-22T14:00:00Z", deletedBy: "Ali" });
});

test("deletion revokes signed public invoice links before storage is read", async () => {
  let link = "";
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 1);
    const html = calls.find(c => c.path === "editMessageText")!.body.text;
    link = /href="(https:\/\/finance.test\/api\/public\/top-ups\/[^"]+)"/.exec(html)![1].replaceAll("&amp;", "&");
  });
  await mocked(async calls => {
    const response = await handlePublicTopUps(new Request(link), env);
    assert.equal(response?.status, 404); assert.equal(calls.filter(c => c.path === "documents:get").length, 0);
  }, { ...pending, version: 2, deletedAt: "2026-10-22T14:00:00Z", deletedBy: "Ali" });
});

test("Telegram setup reports group approval access and checks notification recipients", async () => {
  const original = globalThis.fetch; let recipientLeft = false, wagnerCanSend = true; const checked: number[] = [];
  globalThis.fetch = async (input, init) => {
    const path = String(input).split("/").at(-1), body = JSON.parse(String(init?.body));
    let result;
    if (path === "getMe") result = { id: 999, username: "test-bot" };
    else if (path === "getChat") result = body.chat_id === env.TOPUP_WAGNER_CHAT_ID
      ? { id: -123, type: "group", title: "Wagner Group Internal", permissions: { can_send_messages: wagnerCanSend } } : { title: "Top-Up Request" };
    else if (path === "getChatMember") { checked.push(body.user_id); result = { status: body.user_id === 222 && recipientLeft ? "left" : "member" }; }
    else throw new Error(`Unexpected Telegram write: ${path}`);
    return Response.json({ ok: true, result });
  };
  try {
    const result = await topUpSetup(env) as { ready: boolean; recipients: string[]; approvalAccess: string; paymentConfirmer: string };
    assert.equal(result.ready, true); assert.deepEqual(result.recipients, ["Amin", "Ali M"]);
    assert.equal(result.approvalAccess, "group-members"); assert.equal(result.paymentConfirmer, "Ali M");
    assert.deepEqual(checked.sort((a, b) => a - b), [222, 333, 999, 999]);
    wagnerCanSend = false; assert.equal((await topUpSetup(env) as { ready: boolean }).ready, false); wagnerCanSend = true;
    recipientLeft = true; assert.equal((await topUpSetup(env) as { ready: boolean }).ready, false);
  } finally { globalThis.fetch = original; }
});

test("public submissions enforce the expected-spend minimum before invoice intake", async () => {
  await mocked(async calls => {
    const form = new FormData();
    form.set("details", JSON.stringify({ ...pending, submissionId: "12345678-1234-1234-1234-123456789abc", wiseLink: "", notes: "", bmNames: [], accountNames: [], expectedThreeDaysSpend: 0 }));
    form.set("invoice", new File(["%PDF-1.4\n%%EOF"], "invoice.pdf", { type: "application/pdf" }));
    const response = await handlePublicTopUps(new Request("https://finance.test/api/public/top-ups", { method: "POST", headers: { Origin: "https://finance.test" }, body: form }), env);
    assert.equal(response?.status, 400); assert.match((await response!.json()).message, /at least 1,000 USD/);
    assert.deepEqual(calls.map(c => c.path), ["topUps:rateLimit"]);
  });
});


test("only the first notification sends a message; all later states edit the same card", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 1);
    assert.equal(calls.filter(c => c.path === "sendMessage").length, 1);
    assert.equal(calls.filter(c => c.path === "editMessageText").length, 0);
    assert.equal(calls.find(c => c.path === "topUps:saveMessage")!.body.args[0].messageId, 8);
  }, { ...pending, telegramMessageId: undefined });
  for (const status of ["pending", "approved", "paid"]) await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
    const edit = calls.find(c => c.path === "editMessageText")!.body;
    assert.equal(edit.message_id, 7); assert.match(edit.text, new RegExp(`Status: ${status[0].toUpperCase() + status.slice(1)}`));
    assert.equal(calls.find(c => c.path === "topUps:saveMessage")!.body.args[0].messageId, 7);
    if (status === "paid") assert.deepEqual(edit.reply_markup.inline_keyboard, []);
  }, { ...pending, status, version: 2, draftStatus: "created" });
});
test("amount instructions and input errors edit the request instead of posting group messages", async () => {
  const record = { ...pending, adjustUserId: "333", adjustPromptId: 7, adjustExpiresAt: Date.now() + 600_000, adjustError: "Enter a positive amount" };
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 1);
    assert.match(calls.find(c => c.path === "editMessageText")!.body.text, /reply to this request.*Enter a positive amount/s);
    await handleTopUpTelegram(amountReply(333, "invalid"), env);
    assert.match(calls.find(c => c.path === "topUps:adjustmentPrompt")!.body.args[0].error, /positive amount/);
    assert.equal(calls.filter(c => c.path === "sendMessage" || c.path === "topUps:transition").length, 0);
  }, record);
});
test("draft failures are visible on the same approved card", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    const edit = calls.find(c => c.path === "editMessageText")!.body;
    assert.match(edit.text, /Revolut draft: Needs review/); assert.match(edit.text, /Verify the saved recipient/);
    assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
  }, { ...pending, version: 2, status: "approved", draftStatus: "needs_review", draftError: "Verify the saved recipient" });
});
test("Telegram edit failures never send a replacement group message", async () => {
  const original = globalThis.fetch; const methods: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.includes("api.telegram.org")) return Response.json({ status: "success", value: pending });
    methods.push(url.split("/").at(-1)!);
    return Response.json({ ok: false, error_code: 400, description: "Bad Request: message to edit not found" }, { status: 400 });
  };
  try { await assert.rejects(sendTopUpNotification(env, id as never, 1), /editMessageText request failed/); assert.deepEqual(methods, ["editMessageText"]); }
  finally { globalThis.fetch = original; }
});

test("a Telegram unchanged-message response is successful and never triggers a new message", async () => {
  const original = globalThis.fetch; const methods: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.includes("api.telegram.org")) {
      const body = JSON.parse(String(init?.body));
      return Response.json({ status: "success", value: body.path === "topUps:get" ? pending : null });
    }
    methods.push(url.split("/").at(-1)!);
    return Response.json({ ok: false, error_code: 400, description: "Bad Request: message is not modified: specified new message content and reply markup are exactly the same" }, { status: 400 });
  };
  try { await sendTopUpNotification(env, id as never, 1); assert.deepEqual(methods, ["editMessageText"]); }
  finally { globalThis.fetch = original; }
});

test("a created draft's review warning stays on the original request message", async () => {
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    const edit = calls.find(c => c.path === "editMessageText")!.body;
    assert.match(edit.text, /Ready in Transfers → Drafts/);
    assert.match(edit.text, /⚠️ Check recipient &amp; reference before sending/);
    assert.equal(edit.message_id, 7); assert.equal(calls.filter(c => c.path === "sendMessage").length, 0);
  }, { ...pending, version: 2, status: "approved", draftStatus: "created", draftWarning: "Check recipient & reference before sending" });
});

test("Amin can reject and rejected cards have no approval or paid buttons", async () => {
  await mocked(async calls => {
    await handleTopUpTelegram(callback(333, "reject"), env);
    const args = calls.find(c => c.path === "topUps:transition")!.body.args[0];
    assert.equal(args.actor, "Amin"); assert.equal(args.action, "reject");
    assert.match(calls.find(c => c.path === "answerCallbackQuery")!.body.text, /rejected/);
  });
  await mocked(async calls => {
    await sendTopUpNotification(env, id as never, 2);
    const sent = calls.find(c => c.path === "editMessageText")!.body;
    assert.deepEqual(sent.reply_markup.inline_keyboard, []); assert.match(sent.text, /Rejected Topup Request/);
    assert.doesNotMatch(sent.text, /tg:\/\/user/);
  }, { ...pending, version: 2, status: "rejected" });
});
