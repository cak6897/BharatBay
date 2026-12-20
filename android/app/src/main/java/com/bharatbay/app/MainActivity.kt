package com.bharatbay.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.SessionStore
import com.bharatbay.app.ui.*
import com.razorpay.PaymentResultListener

class MainActivity : ComponentActivity(), PaymentResultListener {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SessionStore.init(this)
        setContent { BharatBayApp() }
    }

    // Publish checkout outcome; the active PackBuyer collects it, calls
    // POST /payments/verify server-side, and refreshes the wallet.
    override fun onPaymentSuccess(paymentId: String?) {
        RazorpayResult.events.value = RazorpayEvent.Success(paymentId ?: "")
    }

    override fun onPaymentError(code: Int, description: String?) {
        RazorpayResult.events.value = RazorpayEvent.Failure(code, description ?: "payment failed")
    }
}

@Composable
fun BharatBayApp() {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var screen by remember { mutableStateOf(if (SessionStore.token.isNullOrBlank()) "welcome" else "role") }
    var role by remember { mutableStateOf(SessionStore.role) }
    var kycStatus by remember { mutableStateOf("UNVERIFIED") }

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
