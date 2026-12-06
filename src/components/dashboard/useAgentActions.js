'use client'

import { useMemo } from 'react'
import { useWallet } from '@/components/wallet/WalletProvider'
import { buyMessage, planMessage } from '@/lib/plans'
import { toUnits } from '@/lib/funding'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Every onchain action a user takes, each one signed in their own wallet:
 *   setBudget   the USDC allowance the agent may spend, in dollars (0 revokes it)
 *   enableTokens  associate tokens so buys can land in the account
 *   savePlan    post the plan to the plans topic; the paying wallet is the plan's owner
 *   buyNow      post a one-off buy request there; the agent fills it from the budget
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
      setBudget: (usd) =>
        run(({ AccountAllowanceApproveTransaction }) =>
          new AccountAllowanceApproveTransaction().approveTokenAllowance(
            agent.funding.tokenId,
            wallet.accountId,
            agent.agentAccountId,
            toUnits(usd, agent.funding.decimals),
          ),
        ),
      enableTokens: (tokenIds) =>
        run(({ TokenAssociateTransaction }) => new TokenAssociateTransaction().setAccountId(wallet.accountId).setTokenIds(tokenIds)),
      savePlan: (plan) =>
        run(({ TopicMessageSubmitTransaction }) => new TopicMessageSubmitTransaction().setTopicId(agent.plansTopicId).setMessage(planMessage(plan))),
      buyNow: (buy) =>
        run(({ TopicMessageSubmitTransaction }) => new TopicMessageSubmitTransaction().setTopicId(agent.plansTopicId).setMessage(buyMessage(buy))),
      approveBuy: (scheduleId) =>
        run(({ ScheduleSignTransaction, ScheduleId }) => new ScheduleSignTransaction().setScheduleId(ScheduleId.fromString(scheduleId))),
    }
  }, [agent.agentAccountId, agent.funding, agent.plansTopicId, demo, wallet])
}
