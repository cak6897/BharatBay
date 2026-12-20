package com.bharatbay.app

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.SessionStore
import com.bharatbay.app.ui.*
import com.razorpay.PaymentResultListener
import kotlinx.coroutines.flow.filterNotNull

class MainActivity : ComponentActivity(), PaymentResultListener {

    override fun onPaymentSuccess(paymentId: String?) {
        RazorpayResult.events.value = RazorpayEvent.Success(paymentId ?: "")
    }

    override fun onPaymentError(code: Int, description: String?) {
        RazorpayResult.events.value = RazorpayEvent.Failure(code, description ?: "payment failed")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SessionStore.init(this)
        setContent { BharatBayApp() }
    }
}

@Composable
fun BharatBayApp() {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var screen by remember { mutableStateOf(if (SessionStore.token.isNullOrBlank()) "welcome" else "role") }
    var role by remember { mutableStateOf(SessionStore.role) }
    var kycStatus by remember { mutableStateOf("UNVERIFIED") }

    // Always-composed payment verification: runs regardless of which screen
    // is active, so a checkout success can never be dropped by navigation.
    LaunchedEffect(Unit) {
        RazorpayResult.events.filterNotNull().collect { ev ->
            RazorpayResult.events.value = null // consume
            when (ev) {
                is RazorpayEvent.Success -> {
                    if (ev.razorpayPaymentId.isNotBlank()) {
                        val ok = runCatching {
                            ApiClient.api.verifyPayment(mapOf("razorpay_payment_id" to ev.razorpayPaymentId))
                        }.isSuccess
                        if (ok) {
                            WalletEvents.refresh.value++
                        } else {
                            Toast.makeText(
                                ctx,
                                "Payment received — confirmation pending. Once confirmed, tap Refresh wallet to see your credits.",
                                Toast.LENGTH_LONG,
                            ).show()
                        }
                    }
                }
                is RazorpayEvent.Failure -> {
                    Toast.makeText(ctx, "Payment cancelled or failed", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    LaunchedEffect(screen) {
        if (screen == "role" || screen == "seller" || screen == "buyer") {
            try { kycStatus = ApiClient.api.kycStatus().kyc_status } catch (_: Exception) { }
        }
    }

    when (screen) {
        "welcome" -> WelcomeScreen(onDone = {
            screen = if (SessionStore.token.isNullOrBlank()) "login" else "role"
        })
        "login" -> LoginScreen(onLoggedIn = { screen = "role" })
        "role" -> RoleSelectScreen(
            onPick = { r ->
                role = r
                SessionStore.setRole(ctx, r)
                screen = r
            },
            onLogout = {
                SessionStore.clear(ctx)
                screen = "welcome"
            },
        )
        "seller" -> SellerFlow(kycStatus, onVerifyKyc = { screen = "kyc" })
        "buyer" -> BuyerFlow(kycStatus, onVerifyKyc = { screen = "kyc" })
        "kyc" -> KycScreen(onDone = { status ->
            kycStatus = status
            screen = role ?: "role"
        })
    }
}
