import { useState } from 'react'
import { StyleSheet, Text } from 'react-native'

import { updateOrderDetails } from '../../services/api/handlers'
import { colors, typography } from '../../theme'
import AppTextInput from '../forms/AppTextInput'
import AppButton from '../forms/AppButton'
import Sheet from '../wallet/Sheet'

const { fontFamily } = typography

/**
 * OrderDetailsSheet — buyer-maintained delivery details for an order that has
 * not been funded yet (`PATCH /orders/{id}/update/`, buyer only, order must be
 * `pending_payment`).
 *
 * Mount it only while it is open (`{detailsOpen ? <OrderDetailsSheet … /> : null}`)
 * so the fields always start from the latest order without an effect-based
 * reset.
 */
export default function OrderDetailsSheet({ visible, order, onClose, onSaved }) {
  const [address, setAddress] = useState(order?.shipping_address ?? '')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setError('')
    const trimmedAddress = address.trim()
    if (!trimmedAddress) {
      setError('Add a delivery address so the seller knows where to send the order.')
      return
    }

    setSaving(true)
    try {
      const saved = await updateOrderDetails(order.id, {
        shipping_address: trimmedAddress,
        notes: notes.trim(),
      })
      // The endpoint returns only the writable fields; keep the rest of the
      // order the screen already has.
      onSaved?.({ ...order, ...saved })
    } catch (e) {
      setError(e?.message || 'We couldn’t save these details. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      visible={visible}
      title="Delivery details"
      subtitle="The seller sees this address and any notes you add. It can be edited until the escrow is funded."
      onClose={onClose}
      closeDisabled={saving}
      footer={
        <AppButton
          title="Save details"
          icon="save"
          fullWidth
          loading={saving}
          onPress={save}
        />
      }
    >
      <AppTextInput
        label="Delivery address"
        required
        value={address}
        onChangeText={setAddress}
        placeholder="Street, area, city, state"
        multiline
        autoCapitalize="sentences"
        helper="Include any landmarks the courier may need."
      />
      <AppTextInput
        label="Notes for the seller"
        value={notes}
        onChangeText={setNotes}
        placeholder="Delivery preferences, contact window, etc. (optional)"
        multiline
        autoCapitalize="sentences"
      />
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  error: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.danger,
  },
})
