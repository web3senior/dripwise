'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const WalletContext = createContext(null)

const PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID

/**
 * HashPack (and any Hedera WalletConnect wallet) through @hashgraph/hedera-wallet-connect. The
 * library touches window and IndexedDB, so it is imported on first use, never during render.
 * `execute(tx)` freezes a transaction with the wallet's signer, asks the wallet to sign and submit
 * it, and resolves with the receipt.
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
    const response = await transaction.executeWithSigner(signer)
    return response.getReceiptWithSigner(signer)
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
