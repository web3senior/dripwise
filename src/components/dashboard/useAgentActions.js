'use client'

import { useMemo } from 'react'
import { useWallet } from '@/components/wallet/WalletProvider'
import { planMessage } from '@/lib/plans'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Every onchain action a user takes, each one signed in their own wallet:
 *   setBudget   the HBAR allowance the agent may spend (0 revokes it)
 *   enableTokens  associate tokens so buys can land in the account
 *   savePlan    post the plan to the plans topic; the paying wallet is the plan's owner
 *   approveBuy  add the user's signature to a scheduled buy
 * In the preview nothing is sent: each action waits a moment and succeeds, so the flow can be
 * tried without a wallet.
 */
export function useAgentActions({ agent, demo }) {
  const wallet = useWallet()

  return useMemo(() => {
    const run = async (build) => {
      if (demo) {
        await wait(900)
        return null
      }
      const sdk = await import('@hiero-ledger/sdk')
      return wallet.execute(build(sdk))
    }

    return {
      setBudget: (hbar) =>
        run(({ AccountAllowanceApproveTransaction, Hbar }) =>
          new AccountAllowanceApproveTransaction().approveHbarAllowance(wallet.accountId, agent.agentAccountId, new Hbar(Math.round(hbar))),
        ),
      enableTokens: (tokenIds) =>
        run(({ TokenAssociateTransaction }) => new TokenAssociateTransaction().setAccountId(wallet.accountId).setTokenIds(tokenIds)),
      savePlan: (plan) =>
        run(({ TopicMessageSubmitTransaction }) => new TopicMessageSubmitTransaction().setTopicId(agent.plansTopicId).setMessage(planMessage(plan))),
      approveBuy: (scheduleId) =>
        run(({ ScheduleSignTransaction, ScheduleId }) => new ScheduleSignTransaction().setScheduleId(ScheduleId.fromString(scheduleId))),
    }
  }, [agent.agentAccountId, agent.plansTopicId, demo, wallet])
}
