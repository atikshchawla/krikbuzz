# Evaluate Krikbuzz Live

[Day 5 results](results.md) · [Release checks](release-checks.md)

[Open the demo](https://krikbuzz-48vx.onrender.com) · [Local setup](../../README.md#run-the-live-match) · [HTTP and WebSocket examples](api.md) · [Architecture and scale](architecture.md)

The demo runs a simulated T20 match. The free service can sleep when idle,
pausing play until it wakes. The checks below describe expected behavior.
Record disabled integrations and unsupported browser features separately.

## Follow one over

1. **Start as a guest.** Open the feed in two windows. Match the newest
   delivery and score, then watch the next one arrive without refreshing.
   A wide adds runs without advancing the legal-ball count. When
   [commentary](../ball-commentary.md) is enabled, the line can arrive after the ball.
2. **Check the scorecard.** Compare batting and bowling figures with the
   feed. Expand [Over by over](../match-analytics.md), inspect an earlier
   total and select **Show latest**. During a chase, check that the target
   is one more than the first innings total.
3. **Sign in from Predictions.** Use a disposable local fan account for
   writes. After [email sign-in](../email-auth.md), check the panel and
   target again. Wait for an open over, select a range and choose **Lock my pick**.
   Check that a second submission cannot replace it. After settlement,
   compare [recent picks](../over-predictions.md) with the public
   [leaderboard](../leaderboard.md). A new game starts fresh standings.
4. **Try Chat and Ask.** Guests can read chat. With Redis and moderation
   configured, send a short message and check the other window for one copy.
   In [Ask](../ask.md), try “Who is the top scorer?” and compare the answer
   with the card at the displayed sequence. New deliveries can change the answer.
5. **Check recovery locally.** Disconnect one window for several balls
   without reloading, then reconnect. Compare its score and recent attempts
   with the uninterrupted window. Use the [replay example](api.md) to inspect
   sequence order independently of the UI.

## Mobile checklist

- [ ] At 320 and 390 CSS pixels, switch between Feed, Scorecard, Predictions,
  Leaderboard, Chat and Ask. Check that the score stays readable and Back
  restores the previous panel.
- [ ] Rotate to short landscape. Scroll past the score and reach the last
  control. At desktop width (1024 px or more), check the feed beside a panel.
- [ ] Switch [theme](../theme-preferences.md), filter [commentary](../commentary-filters/README.md)
  and check that new balls still update the score.

| Match centre | Scorecard | Ask |
| --- | --- | --- |
| ![Mobile chase](../match-centre/390.png) | ![Mobile batting and bowling figures](../images/scorecard-mobile.png) | ![Mobile question panel](../images/ask-mobile.png) |

These repository captures illustrate layout. The [chase fixture](../match-centre/README.md)
uses mocked connections. See also the [desktop view](../match-centre/1440.png).

## Optional features and bonuses

- [ ] **[Google sign-in](../google-login.md)** appears when configured. Start
  from a protected panel and check the return path.
- [ ] **[Two hubs](../free-cloud-runtime.md#redis-fanout)** share deliveries.
  Use the [local evaluation procedure](../live-evaluation.md#reproduce-locally)
  for Redis evidence. Two matching screens alone cannot distinguish IPC from Redis.
- [ ] **[Innings summaries](../innings-summaries.md)** require the AI worker
  for generation. Expand a completed innings and compare its three highlights
  with the scorecard.
- [ ] **[Offline scorecard](../offline-scorecard.md)** needs HTTPS or localhost.
  Let the service worker install, then reload offline. Check the saved figures,
  stale warning and timestamp. Reconnect and verify that live play resumes.
- [ ] **[Wicket alerts](../wicket-push.md)** need configured push keys and a
  supported browser. On a test device opt in, check a future wicket in the
  background, then turn alerts off. A blocked permission should leave the feed usable.
- [ ] **[Voice questions](../ask.md#voice-questions)** depend on browser speech
  recognition. Select **Use voice**, review and edit the transcript before
  submitting. Check that typing works with microphone access denied.
