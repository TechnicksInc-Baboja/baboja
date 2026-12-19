import { Feather } from '@expo/vector-icons'
import Constants, { AppOwnership } from 'expo-constants'
import * as Crypto from 'expo-crypto'
import * as ExpoLinking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'

import {
  AppButton,
  Card,
  DepositSheet,
  EmptyState,
  ErrorView,
  LoadingView,
  PriceText,
  ScreenContainer,
  WalletOverviewCard,
  WalletPagination,
  WalletTransactionRow,
  WithdrawSheet,
} from '../../components'
import {
  fetchWallet,
  fetchWalletChartTransactions,
  fetchWalletPendingDeposit,
  fetchWalletTransactionPage,
  initializeWalletDeposit,
  verifyWalletDeposit,
  withdrawFromWallet,
} from '../../services/api/handlers'
import { colors, spacing } from '../../theme'
import { formatCurrency, formatFullDateTime } from '../../utils/format'
import {
  canWithdrawFromWallet,
  findPendingDeposit,
  isDebitTransaction,
  maskBankAccountNumber,
  walletStatusInfo,
  walletTransactionLabel,
  walletTransactionStatusLabel,
} from '../../utils/wallet'

// The verify endpoint reports a not-yet-settled payment under `reference`
// ("Paystack has not confirmed this payment yet..."). Prefer that sentence over
// the client's "reference: ..." concatenation.
function depositErrorMessage(error) {
  return error?.fieldErrors?.reference || error?.message || 'Payment not confirmed yet.'
}

// Registered app scheme (mobile/app.json). A native build returns through
// `mobile://wallet` directly; Expo Go can only receive its own `exp://` URL.
const APP_URL_SCHEME = 'mobile'
const WALLET_PAGE_SIZE = 10

// `appOwnership === 'expo'` is the reliable Expo Go signal (see
// useGoogleSignIn): dev-client execution environments also look like Expo Go
// through other flags.
const IS_EXPO_GO = Constants.appOwnership === AppOwnership.Expo

/**
 * Deep link Paystack's callback should return the browser to. The API validates
 * it against `MOBILE_APP_URL_SCHEMES` before storing it on the deposit.
 */
function walletReturnUrl() {
  return IS_EXPO_GO ? ExpoLinking.createURL('wallet') : `${APP_URL_SCHEME}://wallet`
}

// Values from the API's redirect are single strings, but `parse` types query
// params as possibly repeated; take the first value if that ever changes.
function firstParam(value) {
  return Array.isArray(value) ? value[0] : value
}

// Read the `deposit`/`reference` markers the API appends to the app deep link
// after Paystack redirects back. Returns null for anything that is not a
// checkout return.
function depositReturnParams(result) {
  if (result?.type !== 'success' || !result.url) return null
  try {
    const params = ExpoLinking.parse(result.url)?.queryParams
    if (!params) return null
    return {
      deposit: firstParam(params.deposit),
      reference: firstParam(params.reference),
    }
  } catch {
    return null
  }
}

export default function WalletScreen() {
  const [wallet, setWallet] = useState(null)
  const [txs, setTxs] = useState([])
  const [chartTxs, setChartTxs] = useState([])
  const [currentPage, setCurrentPage] = useState(1)
  const [totalTxCount, setTotalTxCount] = useState(0)
  const [totalTxPages, setTotalTxPages] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selected, setSelected] = useState(null)
  const [depositOpen, setDepositOpen] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [overviewRange, setOverviewRange] = useState('1M')
  // A Paystack checkout that has not been confirmed yet. Kept after the
  // browser closes so the user can retry the confirmation without paying again.
  const [pendingDeposit, setPendingDeposit] = useState(null)
  const [checking, setChecking] = useState(false)
  // The last deep link handled, so the initial URL and the `url` event for the
  // same payment do not verify twice.
  const handledReturnUrl = useRef(null)
  const withdrawRequestRef = useRef(null)

  const applyTransactionPage = useCallback((pageData) => {
    setTxs(pageData.items)
    setTotalTxCount(pageData.count)
    setTotalTxPages(Math.ceil(pageData.count / WALLET_PAGE_SIZE))
  }, [])

  const loadPage = useCallback(async (page, initial = false) => {
    if (initial) setLoading(true)
    setHistoryLoading(true)
    setError(null)
    try {
      const [w, pageData, pendingDeposit] = await Promise.all([
        fetchWallet(),
        fetchWalletTransactionPage(page, WALLET_PAGE_SIZE),
        page === 1 ? fetchWalletPendingDeposit() : Promise.resolve(null),
      ])
      setWallet(w)
      applyTransactionPage(pageData)

      // A checkout started in a previous app session leaves a `pending`
      // deposit in the backend history. Recover it so the user can verify the
      // payment instead of paying a second time.
      const pending = findPendingDeposit(pageData.items) ||
        findPendingDeposit(pendingDeposit ? [pendingDeposit] : [])
      if (pending) {
        setPendingDeposit(
          (current) =>
            current ?? {
              reference: pending.reference,
              amount: pending.amount,
              authorizationUrl: null,
              message:
                'Paystack has not confirmed this deposit yet. Check the status to credit your wallet once the payment settles.',
            }
        )
      }
    } catch (e) {
      if (initial) {
        setWallet(null)
        setTxs([])
        setTotalTxCount(0)
        setTotalTxPages(0)
      }
      setError(e.message || 'Failed to load wallet')
    } finally {
      setHistoryLoading(false)
      if (initial) setLoading(false)
    }
  }, [applyTransactionPage])

  const loadChartTransactions = useCallback(async () => {
    try {
      setChartTxs(await fetchWalletChartTransactions())
    } catch {
      setChartTxs([])
    }
  }, [])

  useEffect(() => {
    loadPage(currentPage, currentPage === 1)
  }, [currentPage, loadPage])

  useEffect(() => {
    loadChartTransactions()
  }, [loadChartTransactions])

  const retryLoad = useCallback(() => {
    loadPage(currentPage, true)
    loadChartTransactions()
  }, [currentPage, loadChartTransactions, loadPage])

  const refreshTransactions = useCallback(async () => {
    try {
      const [pageData, chartData] = await Promise.all([
        fetchWalletTransactionPage(currentPage, WALLET_PAGE_SIZE),
        fetchWalletChartTransactions(),
      ])
      applyTransactionPage(pageData)
      setChartTxs(chartData)
    } catch {
      // The balance is already correct; a stale history row is not worth an
      // error screen.
    }
  }, [applyTransactionPage, currentPage])

  const refreshPendingWithdrawals = useCallback(async () => {
    try {
      const [freshWallet, pageData, chartData] = await Promise.all([
        fetchWallet(),
        fetchWalletTransactionPage(currentPage, WALLET_PAGE_SIZE),
        fetchWalletChartTransactions(),
      ])
      setWallet(freshWallet)
      applyTransactionPage(pageData)
      setChartTxs(chartData)
    } catch (refreshError) {
      console.warn('Failed to refresh pending withdrawal status:', refreshError)
    }
  }, [applyTransactionPage, currentPage])

  const hasPendingWithdrawal =
    txs.some((tx) => tx.type === 'withdrawal' && tx.status === 'pending') ||
    chartTxs.some((tx) => tx.type === 'withdrawal' && tx.status === 'pending')

  useEffect(() => {
    if (!hasPendingWithdrawal) return undefined
    const timer = setInterval(refreshPendingWithdrawals, 10000)
    return () => clearInterval(timer)
  }, [hasPendingWithdrawal, refreshPendingWithdrawals])

  // Confirm a Paystack reference and apply the wallet the API returns.
  // Verification is idempotent, so re-checking a paid reference is safe.
  const confirmDeposit = useCallback(async (reference) => {
    const result = await verifyWalletDeposit(reference)
    if (result?.wallet) setWallet(result.wallet)
    setPendingDeposit(null)
    refreshTransactions()
    return {
      confirmed: true,
      message: `Your wallet was credited. New balance: ${formatCurrency(result?.wallet?.balance)}.`,
    }
  }, [refreshTransactions])

  // A Paystack checkout returns the browser to the API, which forwards it to
  // this app's deep link. `openAuthSessionAsync` normally resolves on that
  // redirect, but the app can also be launched cold by the link, so listen for
  // it as well. Verification stays idempotent and backend-authoritative.
  useEffect(() => {
    const handleReturn = (url) => {
      if (!url || url === handledReturnUrl.current) return
      handledReturnUrl.current = url
      const params = depositReturnParams({ type: 'success', url })
      if (params?.deposit !== 'success' || !params.reference) return
      confirmDeposit(params.reference).catch(() => {
        // The pending card below lets the user retry "Check payment status".
      })
    }
    const subscription = ExpoLinking.addEventListener('url', ({ url }) => handleReturn(url))
    ExpoLinking.getInitialURL().then(handleReturn).catch(() => {})
    return () => subscription.remove()
  }, [confirmDeposit])

  // Open the Paystack checkout. Web uses a new tab (its callback goes to the
  // website). Native uses an auth session so the browser closes as soon as
  // Paystack redirects to the app's return URL.
  const openCheckout = useCallback(async (url, returnUrl) => {
    if (Platform.OS === 'web') {
      await Linking.openURL(url)
      return null
    }
    if (!returnUrl) {
      await WebBrowser.openBrowserAsync(url, {
        dismissButtonStyle: 'close',
        enableBarCollapsing: true,
        showTitle: true,
      })
      return null
    }
    return WebBrowser.openAuthSessionAsync(url, returnUrl, {
      dismissButtonStyle: 'close',
      enableBarCollapsing: true,
      showTitle: true,
    })
  }, [])

  // Confirm a checkout that just closed. The API appends `deposit` and
  // `reference` to the app deep link; fall back to the reference this screen
  // started when the browser was dismissed before the redirect happened.
  const finishCheckout = useCallback(async (result, reference) => {
    const params = depositReturnParams(result)
    if (params?.deposit === 'failed') {
      // Paystack reported a terminal failure, so this reference can never be
      // credited. Drop the retry card rather than offering a dead checkout.
      setPendingDeposit((prev) => (prev && prev.reference === reference ? null : prev))
      return {
        confirmed: false,
        failed: true,
        message: 'Paystack did not complete this payment. You can try again.',
      }
    }
    try {
      return await confirmDeposit(params?.reference || reference)
    } catch (depositError) {
      setPendingDeposit((prev) =>
        prev && prev.reference === reference
          ? { ...prev, message: depositErrorMessage(depositError) }
          : prev
      )
      // Unsettled (`pending`) or failed verification is not an exception the
      // form should swallow: report it, and leave the wallet screen's card for
      // a retry.
      return {
        confirmed: false,
        message: params
          ? depositErrorMessage(depositError)
          : 'The checkout was closed before Paystack confirmed the payment. Tap "Check payment status" once you have paid.',
      }
    }
  }, [confirmDeposit])

  const handleDeposit = useCallback(async (amount) => {
    const returnUrl = Platform.OS === 'web' ? null : walletReturnUrl()
    const started = await initializeWalletDeposit(amount, returnUrl)
    setPendingDeposit({
      reference: started.reference,
      amount,
      authorizationUrl: started.authorization_url,
      message: 'Waiting for Paystack to confirm the payment.',
    })

    // A redirect back to the app is only a signal to check; the wallet is
    // credited by the API after Paystack confirms the payment.
    const result = await openCheckout(started.authorization_url, returnUrl)

    if (Platform.OS === 'web') {
      return {
        confirmed: false,
        message:
          'Checkout opened in a new tab. After paying, tap "Check payment status" on the wallet screen to credit your wallet.',
      }
    }

    return finishCheckout(result, started.reference)
  }, [finishCheckout, openCheckout])

  const checkPendingDeposit = async () => {
    if (!pendingDeposit || checking) return
    setChecking(true)
    try {
      await confirmDeposit(pendingDeposit.reference)
    } catch (depositError) {
      setPendingDeposit((prev) =>
        prev && prev.reference === pendingDeposit.reference
          ? { ...prev, message: depositErrorMessage(depositError) }
          : prev
      )
    } finally {
      setChecking(false)
    }
  }

  // Re-open the same checkout (the web tab may have been blocked) and, on
  // native, try to confirm the payment once the app is returned to.
  const reopenCheckout = async () => {
    if (!pendingDeposit?.authorizationUrl || checking) return
    const returnUrl = Platform.OS === 'web' ? null : walletReturnUrl()
    try {
      const result = await openCheckout(pendingDeposit.authorizationUrl, returnUrl)
      if (Platform.OS !== 'web') await finishCheckout(result, pendingDeposit.reference)
    } catch {
      // The pending card keeps the reason the deposit is not confirmed.
    }
  }

  const handleWithdraw = async ({ amount, bankCode, accountNumber, accountName }) => {
    const withdrawal = {
      amount: String(amount),
      bankCode,
      accountNumber,
      accountName,
    }
    const fingerprint = JSON.stringify(withdrawal)
    let retryRequest = withdrawRequestRef.current
    if (!retryRequest || retryRequest.fingerprint !== fingerprint) {
      retryRequest = { fingerprint, key: `wd_${Crypto.randomUUID()}` }
      withdrawRequestRef.current = retryRequest
    }
    const result = await withdrawFromWallet({
      ...withdrawal,
      idempotencyKey: retryRequest.key,
    })
    const transactionStatus = result?.transaction?.status
    if (['pending', 'completed', 'failed'].includes(transactionStatus)) {
      withdrawRequestRef.current = null
    }
    if (result?.wallet) setWallet(result.wallet)
    refreshTransactions()
    if (transactionStatus === 'failed') {
      return {
        status: 'failed',
        message: `${result.transaction?.failure_reason || 'Paystack could not complete this withdrawal.'} The reserved funds have been returned to your wallet.`,
      }
    }
    if (transactionStatus === 'completed') {
      return {
        status: 'completed',
        message: `${formatCurrency(amount)} was sent to ${accountName} (${maskBankAccountNumber(accountNumber)}).`,
      }
    }
    if (transactionStatus === 'pending') {
      if (result?.transaction?.otp_required) {
        return {
          status: 'awaiting_otp',
          message: `${formatCurrency(amount)} is awaiting authorization. An OTP has been sent to the business phone to complete the transaction.`,
        }
      }
      return {
        status: 'pending',
        message: `${formatCurrency(amount)} is being processed for ${accountName}. The amount is reserved and the status will refresh automatically.`,
      }
    }
    return {
      status: 'unknown',
      message: 'The withdrawal status could not be confirmed. Check your transaction history before trying again.',
    }
  }

  const statusInfo = walletStatusInfo(wallet?.status)
  const withdrawalsEnabled = canWithdrawFromWallet(wallet)
  const selectedIsDebit = selected ? isDebitTransaction(selected.type) : false

  if (loading) return <LoadingView />
  if (error) return <ErrorView message={String(error)} onRetry={retryLoad} />

  return (
    <ScreenContainer scroll>
      <WalletOverviewCard
        transactions={chartTxs}
        balance={wallet?.balance || '0.00'}
        rangeKey={overviewRange}
        onRangeChange={setOverviewRange}
      >
        <AppButton
          title="Add money"
          icon="plus"
          onPress={() => setDepositOpen(true)}
          style={styles.action}
        />
        <AppButton
          title="Withdraw"
          icon="arrow-up-right"
          variant="outline"
          onPress={() => setWithdrawOpen(true)}
          disabled={!withdrawalsEnabled}
          style={styles.action}
        />
      </WalletOverviewCard>

      {statusInfo.message ? (
        <Card style={styles.statusCard}>
          <View style={styles.pendingHeader}>
            <Feather name="alert-triangle" size={15} color={colors.warning} />
            <Text style={styles.pendingTitle}>{statusInfo.label}</Text>
          </View>
          <Text style={styles.pendingText}>{statusInfo.message}</Text>
        </Card>
      ) : null}

      {pendingDeposit ? (
        <Card style={styles.pendingCard}>
          <View style={styles.pendingHeader}>
            <Feather name="clock" size={15} color={colors.warning} />
            <Text style={styles.pendingTitle}>Deposit not confirmed yet</Text>
          </View>
          <Text style={styles.pendingText}>{pendingDeposit.message}</Text>
          <Text style={styles.pendingRef}>
            {formatCurrency(pendingDeposit.amount)} - Reference: {pendingDeposit.reference}
          </Text>
          <View style={styles.pendingActions}>
            <AppButton
              title="Check payment status"
              size="sm"
              loading={checking}
              onPress={checkPendingDeposit}
            />
            {pendingDeposit.authorizationUrl ? (
              <AppButton
                title="Open checkout"
                size="sm"
                variant="outline"
                disabled={checking}
                onPress={reopenCheckout}
              />
            ) : null}
            <AppButton
              title="Dismiss"
              size="sm"
              variant="ghost"
              disabled={checking}
              onPress={() => setPendingDeposit(null)}
            />
          </View>
        </Card>
      ) : null}

      <View style={styles.historyHeader}>
        <Text style={styles.sectionTitle}>Transaction history</Text>
        {totalTxCount > 0 ? (
          <View style={styles.historyMeta}>
            {historyLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            <Text style={styles.totalCount}>{totalTxCount.toLocaleString('en-NG')} total</Text>
          </View>
        ) : null}
      </View>
      {txs.length === 0 ? (
        <EmptyState title="No transactions" description="Your wallet transactions will appear here." />
      ) : (
        <>
          <FlatList
            data={txs}
            keyExtractor={(x) => String(x.id)}
            renderItem={({ item }) => (
              <Pressable onPress={() => setSelected(item)}>
                <WalletTransactionRow tx={item} />
              </Pressable>
            )}
            scrollEnabled={false}
          />
          <WalletPagination
            currentPage={currentPage}
            totalPages={totalTxPages}
            totalCount={totalTxCount}
            pageSize={WALLET_PAGE_SIZE}
            loading={historyLoading}
            onPageChange={setCurrentPage}
          />
        </>
      )}

      <DepositSheet
        visible={depositOpen}
        onClose={() => setDepositOpen(false)}
        onSubmit={handleDeposit}
      />
      <WithdrawSheet
        visible={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        balance={wallet?.balance || '0.00'}
        onSubmit={handleWithdraw}
      />

      <Modal visible={!!selected} animationType="slide" transparent>
        <Pressable style={styles.modalBg} onPress={() => setSelected(null)}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Transaction details</Text>
            {selected && (
              <>
                <View style={styles.row}><Text style={styles.label}>Type</Text><Text style={styles.value}>{walletTransactionLabel(selected)}</Text></View>
                <View style={styles.row}>
                  <Text style={styles.label}>Amount</Text>
                  <View style={styles.detailAmount}>
                    <Text style={[styles.detailSign, selectedIsDebit ? styles.debitText : styles.creditText]}>
                      {selectedIsDebit ? '-' : '+'}
                    </Text>
                    <PriceText
                      amount={selected.amount}
                      color={selectedIsDebit ? colors.danger : colors.success}
                      style={styles.amountValue}
                    />
                  </View>
                </View>
                <View style={styles.row}><Text style={styles.label}>Status</Text><Text style={styles.value}>{walletTransactionStatusLabel(selected.status)}</Text></View>
                {selected.otp_required ? (
                  <View style={styles.failureReason}>
                    <Text style={styles.label}>Authorization</Text>
                    <Text style={styles.value}>OTP sent to the business phone</Text>
                  </View>
                ) : null}
                {selected.status === 'failed' && selected.failure_reason ? (
                  <View style={styles.failureReason}>
                    <Text style={styles.label}>Failure reason</Text>
                    <Text style={styles.value}>{selected.failure_reason}</Text>
                  </View>
                ) : null}
                <View style={styles.row}><Text style={styles.label}>Reference</Text><Text style={styles.value}>{selected.reference || '-'}</Text></View>
                <View style={styles.row}><Text style={styles.label}>Date</Text><Text style={styles.value}>{formatFullDateTime(selected.created_at)}</Text></View>
                {selected.description ? <Text style={styles.desc}>{selected.description}</Text> : null}
              </>
            )}
            <Pressable onPress={() => setSelected(null)} style={styles.closeBtn}><Text style={styles.closeText}>Close</Text></Pressable>
          </View>
        </Pressable>
      </Modal>
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  action: { flex: 1 },
  pendingCard: {
    marginBottom: 16,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(217,119,6,0.25)',
    backgroundColor: colors.warningBg,
  },
  statusCard: {
    marginBottom: 16,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(220,38,38,0.25)',
    backgroundColor: colors.dangerBg,
  },
  pendingHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pendingTitle: { fontSize: 13.5, fontWeight: '700', color: colors.gray[900] },
  pendingText: { fontSize: 13, lineHeight: 19, color: colors.gray[700] },
  pendingRef: { fontSize: 11.5, color: colors.gray[600] },
  pendingActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1], marginTop: 4 },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  historyMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  totalCount: { fontSize: 11, color: colors.gray[500] },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.gray[900] },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: colors.white, borderTopLeftRadius: 12, borderTopRightRadius: 12, padding: 16 },
  modalTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  label: { color: colors.gray[600] },
  value: { fontWeight: '600', color: colors.gray[900] },
  detailAmount: { flexDirection: 'row', alignItems: 'center' },
  detailSign: { fontSize: 13, fontWeight: '700', marginRight: 1 },
  debitText: { color: colors.danger },
  creditText: { color: colors.success },
  amountValue: { fontWeight: '600' },
  desc: { marginTop: 8, color: colors.gray[800] },
  failureReason: { marginTop: 8, gap: 4 },
  closeBtn: { marginTop: 16, alignSelf: 'center', padding: 10 },
  closeText: { color: colors.primary, fontWeight: '600' },
})
