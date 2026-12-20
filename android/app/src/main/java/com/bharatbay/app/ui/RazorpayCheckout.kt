package com.bharatbay.app.ui

import android.app.Activity
import com.bharatbay.app.data.ApiClient
import com.razorpay.Checkout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

sealed class RazorpayEvent {
    data class Success(val razorpayPaymentId: String) : RazorpayEvent()
    data class Failure(val code: Int, val message: String) : RazorpayEvent()
}

/**
 * Checkout outcomes written by MainActivity (PaymentResultListener) and
 * consumed by the always-composed collector in BharatBayApp — never by
 * individual screens, so a payment success can never be dropped by
 * navigating between tabs.
 */
object RazorpayResult {
    val events = MutableStateFlow<RazorpayEvent?>(null)
}

/** Incremented after the server verifies a payment — screens reload their wallet. */
object WalletEvents {
    val refresh = MutableStateFlow(0)
}

/** Opens the native Razorpay Checkout sheet for a server-created order. */
fun launchRazorpayCheckout(
    activity: Activity,
    orderId: String,
    keyId: String,
    amountPaise: Long,
    description: String,
) {
    val checkout = Checkout()
    val params = JSONObject().apply {
        put("key", keyId)
        put("amount", amountPaise)
        put("currency", "INR")
        put("name", "BharatBay")
        put("description", description)
        put("order_id", orderId) // server-created order — amount is enforced server-side
        put("theme", JSONObject().put("color", "#0A3D62"))
    }
    checkout.open(activity, params)
}

/**
 * Starts a pack purchase: POST /packs/purchase (server creates the Razorpay
 * order for exactly ₹299) then opens the native Checkout sheet. Verification
 * is NOT done here — BharatBayApp's collector handles onPaymentSuccess by
 * calling POST /payments/verify (the server resolves the purchase from the
 * payment itself), then bumps WalletEvents.refresh so screens reload.
 */
class PackBuyer(
    private val scope: CoroutineScope,
    private val activity: Activity?,
    private val onError: (String) -> Unit,
    private val onBusy: (Boolean) -> Unit = {},
) {
    fun buy(kind: String, description: String) {
        if (activity == null) {
            onError("Payments unavailable in this context")
            return
        }
        onBusy(true)
        scope.launch {
            try {
                val r = ApiClient.api.purchasePack(mapOf("kind" to kind))
                if (r.razorpayOrderId != null && r.keyId != null) {
                    launchRazorpayCheckout(
                        activity, r.razorpayOrderId, r.keyId,
                        r.amountPaise ?: 29900L, description)
                } else {
                    onError("Payments not configured on server")
                }
            } catch (e: Exception) {
                onError("Purchase failed — try again")
            } finally {
                onBusy(false)
            }
        }
    }
}
