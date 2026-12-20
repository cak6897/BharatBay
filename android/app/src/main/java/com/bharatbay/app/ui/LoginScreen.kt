package com.bharatbay.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.SessionStore
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(onLoggedIn: () -> Unit) {
    val ctx = LocalContext.current
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var otpSent by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BbCream)
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("Login", fontSize = 24.sp, color = BbNavy)
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it.filter(Char::isDigit).take(10) },
            label = { Text("Mobile number (10 digits)") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
        if (otpSent) {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = code,
                onValueChange = { code = it.filter(Char::isDigit).take(6) },
                label = { Text("OTP (6 digits)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
        }
        Spacer(Modifier.height(16.dp))
        ErrorText(error)
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        if (!otpSent) {
                            val resp = ApiClient.api.otpRequest(mapOf("phone" to phone))
                            otpSent = true
                            resp.dev_otp?.let { code = it } // dev convenience
                        } else {
                            val resp = ApiClient.api.otpVerify(mapOf("phone" to phone, "code" to code))
                            SessionStore.save(ctx, resp.token, null)
                            onLoggedIn()
                        }
                    } catch (e: Exception) {
                        error = if (otpSent) "Invalid or expired OTP" else "Could not send OTP — check server"
                    } finally { busy = false }
                }
            },
            enabled = !busy && phone.length == 10 && (!otpSent || code.length == 6),
            colors = ButtonDefaults.buttonColors(containerColor = BbNavy),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (otpSent) "Verify OTP" else "Send OTP") }
    }
}

@Composable
fun KycScreen(onDone: () -> Unit) {
    val ctx: Context = LocalContext.current
    var busy by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BbCream)
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("Aadhaar eKYC via DigiLocker", fontSize = 20.sp, color = BbNavy)
        Spacer(Modifier.height(12.dp))
        Text(
            "Verify your identity with a secure, consent-based DigiLocker share. " +
                "BharatBay stores only your verified name — never your Aadhaar number.",
            fontSize = 13.sp,
        )
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(60) },
            label = { Text("Full name (as on Aadhaar)") },
            singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(16.dp))
        ErrorText(error)
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        val init = ApiClient.api.kycInit()
                        if (init.mock) {
                            ApiClient.api.kycMockVerify(mapOf("session" to init.session, "name" to name))
                            onDone()
                        } else {
                            // Real flow: open DigiLocker authorize URL in browser;
                            // server callback completes verification.
                            error = "Open in browser: ${init.redirect_url}"
                        }
                    } catch (e: Exception) {
                        error = "KYC failed — try again"
                    } finally { busy = false }
                }
            },
            enabled = !busy && name.length >= 3,
            colors = ButtonDefaults.buttonColors(containerColor = BbSaffron),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (busy) "Verifying…" else "Verify with DigiLocker") }
    }
}
