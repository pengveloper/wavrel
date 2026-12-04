package com.wavrel.relay

/**
 * The first-connection checklist in Settings: the six things that have to work, in the order the
 * person does them, so the screen can tick each one and say what to do next. Pure, for tests.
 */
object GlassSteps {
    enum class Step { APP, APPROVE, CONNECT, LENS, HUB, CARD }

    data class Facts(
        val app: Boolean,
        val approved: Boolean,
        val connected: Boolean,
        val lens: Boolean,
        val hub: Boolean,
        val card: Boolean,
    )

    fun done(f: Facts): List<Pair<Step, Boolean>> = listOf(
        Step.APP to f.app,
        // Each glasses step needs the one before it; the hub steps stand on their own.
        Step.APPROVE to (f.app && f.approved),
        Step.CONNECT to (f.app && f.approved && f.connected),
        Step.LENS to (f.app && f.approved && f.connected && f.lens),
        Step.HUB to f.hub,
        Step.CARD to (f.hub && f.card),
    )

    /** The first step not done yet, or null when everything works. */
    fun next(f: Facts): Step? = done(f).firstOrNull { !it.second }?.first
}
