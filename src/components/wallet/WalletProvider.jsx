'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const WalletContext = createContext(null)

const PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID
// After the wallet says it sent the transaction, how long to wait for the mirror to show it
const CONFIRM_TIMEOUT_MS = 60_000
// With no word from the wallet, how long to keep watching the mirror (the user may be slow to approve)
const WATCH_TIMEOUT_MS = 10 * 60_000
const POLL_MS = 2000

/** The transaction's result through the site's /api/tx, or null while the mirror has not seen it */
const lookup = async (transactionId) => {
  const response = await fetch(`/api/tx?id=${encodeURIComponent(transactionId)}`, { cache: 'no-store' }).catch(() => null)
  const { result } = (await response?.json().catch(() => null)) ?? {}
  return result ?? null
}

/**
 * Sends a frozen transaction through the wallet and resolves once the mirror node shows it.
 * The transaction ID is fixed before sending, so the page watches the mirror from the start and
 * does not depend on the wallet's reply, which some wallets never send after submitting. It also
 * never asks a Hedera node from the browser (the library's receipt query), which hangs on
 * networks that block node ports. A wallet rejection stops the watch.
 */
const sendAndConfirm = (transaction, signer) =>
  new Promise((resolve, reject) => {
    const transactionId = transaction.transactionId.toString()
    let settled = false
    let deadline = Date.now() + WATCH_TIMEOUT_MS
    const finish = (error, value) => {
      if (settled) return
      settled = true
      error ? reject(error) : resolve(value)
    }

    transaction.executeWithSigner(signer).then(
      // The wallet says it went out: the mirror should have it within a minute
      () => {
        deadline = Math.min(deadline, Date.now() + CONFIRM_TIMEOUT_MS)
      },
      (error) => finish(error),
    )

    const poll = async () => {
      while (!settled) {
        await new Promise((resolveWait) => setTimeout(resolveWait, POLL_MS))
        if (settled) return
        const result = await lookup(transactionId)
        if (result === 'SUCCESS') return finish(null, { transactionId, status: result })
        if (result) return finish(new Error(`Hedera rejected the transaction: ${result}`))
        if (Date.now() > deadline) return finish(new Error('Sent, but not confirmed yet. Check your wallet, then refresh.'))
      }
    }
    poll()
  })

/**
 * HashPack (and any Hedera WalletConnect wallet) through @hashgraph/hedera-wallet-connect. The
 * library touches window and IndexedDB, so it is imported on first use, never during render.
 * `execute(tx)` freezes a transaction with the wallet's signer, asks the wallet to sign and submit
 * it, and resolves once the mirror node shows it succeeded.
 */
export function WalletProvider({ network, children }) {
  const connectorRef = useRef(null)
  const [accountId, setAccountId] = useState(null)
  const [status, setStatus] = useState('idle')

  const getConnector = useCallback(async () => {
    if (connectorRef.current) return connectorRef.current
    if (!PROJECT_ID) throw new Error('NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID is not set')
    const [{ DAppConnector, HederaJsonRpcMethod, HederaSessionEvent, HederaChainId }, { LedgerId }] = await Promise.all([
      import('@hashgraph/hedera-wallet-connect'),
      import('@hiero-ledger/sdk'),
    ])
    const connector = new DAppConnector(
      { name: 'Dripwise', description: 'An AI agent that DCAs for you', url: window.location.origin, icons: [`${window.location.origin}/favicon.ico`] },
      network === 'mainnet' ? LedgerId.MAINNET : LedgerId.TESTNET,
      PROJECT_ID,
      Object.values(HederaJsonRpcMethod),
      [HederaSessionEvent.ChainChanged, HederaSessionEvent.AccountsChanged],
      [network === 'mainnet' ? HederaChainId.Mainnet : HederaChainId.Testnet],
    )
    await connector.init()
    connectorRef.current = connector
    return connector
  }, [network])

  // Restore an existing WalletConnect session without prompting
  useEffect(() => {
    if (!PROJECT_ID) return
    let cancelled = false
    getConnector()
      .then((connector) => {
        const signer = connector.signers?.[0]
        if (!cancelled && signer) setAccountId(signer.getAccountId().toString())
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [getConnector])

  const connect = useCallback(async () => {
    setStatus('connecting')
    try {
      const connector = await getConnector()
      await connector.openModal()
      const signer = connector.signers?.[0]
      setAccountId(signer ? signer.getAccountId().toString() : null)
      setStatus('idle')
    } catch (error) {
      setStatus('idle')
      throw error
    }
  }, [getConnector])

  const disconnect = useCallback(async () => {
    await connectorRef.current?.disconnectAll().catch(() => {})
    setAccountId(null)
  }, [])

  const execute = useCallback(async (transaction) => {
    const signer = connectorRef.current?.signers?.[0]
    if (!signer) throw new Error('Connect your wallet first')
    await transaction.freezeWithSigner(signer)
    return sendAndConfirm(transaction, signer)
  }, [])

  const value = useMemo(
    () => ({ accountId, status, configured: Boolean(PROJECT_ID), connect, disconnect, execute }),
    [accountId, status, connect, disconnect, execute],
  )

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

export const useWallet = () => {
  const context = useContext(WalletContext)
  if (!context) throw new Error('useWallet must be used inside WalletProvider')
  return context
}
