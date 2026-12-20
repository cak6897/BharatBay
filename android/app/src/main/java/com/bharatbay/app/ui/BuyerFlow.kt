package com.bharatbay.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.Listing
import com.bharatbay.app.data.ListingDetail
import com.bharatbay.app.data.UnmaskResp
import com.bharatbay.app.MainActivity
import kotlinx.coroutines.launch

@Composable
fun BuyerFlow(kycStatus: String, onVerifyKyc: () -> Unit) {
    var tab by remember { mutableIntStateOf(0) }
    var kyc by remember { mutableStateOf(kycStatus) }
    var refresh by remember { mutableStateOf(0) }

    LaunchedEffect(refresh) {
        try { kyc = ApiClient.api.kycStatus().kyc_status } catch (_: Exception) { }
    }

    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(tab == 0, onClick = { tab = 0 }) { Text("Search", Modifier.padding(12.dp)) }
            Tab(tab == 1, onClick = { tab = 1 }) { Text("My Offers", Modifier.padding(12.dp)) }
            Tab(tab == 2, onClick = { tab = 2 }) { Text("Packs", Modifier.padding(12.dp)) }
        }
        if (kyc != "VERIFIED") KycBadge(kyc, onVerify = onVerifyKyc)
        when (tab) {
            0 -> SearchTab()
            1 -> MyOffersTab()
            else -> PacksTab { refresh++ }
        }
    }
}

@Composable
fun SearchTab() {
    var pincode by remember { mutableStateOf("") }
    var radius by remember { mutableStateOf(10) }
    var vehicleType by remember { mutableStateOf<String?>(null) }
    var results by remember { mutableStateOf<List<Listing>>(emptyList()) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var searched by remember { mutableStateOf(false) }
    var detail by remember { mutableStateOf<ListingDetail?>(null) }
    val scope = rememberCoroutineScope()

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = pincode,
                onValueChange = { pincode = it.filter(Char::isDigit).take(6) },
                label = { Text("PIN code") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true, modifier = Modifier.weight(1f),
            )
            Button(
                onClick = {
                    scope.launch {
                        searched = true
                        searchError = null
                        try {
                            results = ApiClient.api.search(
                                pincode = pincode.ifBlank { null },
                                radiusKm = if (pincode.isBlank() || radius == 0) null else radius,
                                sort = "recent",
                                vehicleType = vehicleType,
                            ).listings
                        } catch (e: Exception) {
                            results = emptyList()
                            searchError = if (e.message?.contains("503") == true)
                                "No PIN centroid is available for this search area yet."
                            else "Search could not be completed."
                        }
                    }
                },
                enabled = pincode.isBlank() || validatePincode(pincode) != null,
                colors = ButtonDefaults.buttonColors(containerColor = BbNavy),
            ) { Text("Search") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(vertical = 8.dp)) {
            listOf(0 to "Exact PIN", 10 to "Within 10 km").forEach { (km, label) ->
                FilterChip(selected = radius == km, onClick = { radius = km }, label = { Text(label) })
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(null to "All", "CAR" to "Cars", "BIKE" to "Bikes").forEach { (type, label) ->
                FilterChip(selected = vehicleType == type, onClick = { vehicleType = type }, label = { Text(label) })
            }
        }
        Text("Karnataka & Goa only. Radius is approximate and uses available PIN centroids.",
            fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        ErrorText(searchError)

        if (detail != null) {
            ListingDetailPanel(detail!!,
                onBack = { detail = null },
                onUnmasked = { d -> detail = d })
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (searched && results.isEmpty() && searchError == null) {
                    item { Text("No matching vehicles found in the selected area.", fontSize = 13.sp) }
                }
                items(results) { l ->
                    Card(onClick = {
                        scope.launch {
                            try { detail = ApiClient.api.listingDetail(l.id) } catch (_: Exception) { }
                        }
                    }) {
                        Row(Modifier.padding(10.dp)) {
                            if (l.images.isNotEmpty()) {
                                AsyncImage(
                                    model = com.bharatbay.app.BuildConfig.API_BASE_URL.trimEnd('/') + l.images.first(),
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(width = 110.dp, height = 80.dp),
                                )
                            }
                            Column(Modifier.padding(start = 10.dp)) {
                                Text(l.title, fontWeight = FontWeight.SemiBold)
                                Text("${if (l.vehicleType == "BIKE") "Bike" else "Car"} • ${l.year} • ${l.km} km • ${l.fuel}", fontSize = 12.sp)
                                Text("${l.city} • ${l.pincode}", fontSize = 12.sp)
                                Text(formatPaise(l.pricePaise), color = BbNavy, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ListingDetailPanel(
    d: ListingDetail,
    onBack: () -> Unit,
    onUnmasked: (ListingDetail) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var offerText by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<String?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var unmasking by remember { mutableStateOf(false) }

    val maxOffer = d.pricePaise * 160L / 100L
    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { TextButton(onClick = onBack) { Text("← Back to results") } }
        item {
            if (d.images.isNotEmpty()) {
                AsyncImage(
                    model = com.bharatbay.app.BuildConfig.API_BASE_URL.trimEnd('/') + d.images.first(),
                    contentDescription = null, contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(200.dp),
                )
            }
        }
        item {
            Column(Modifier.padding(horizontal = 16.dp)) {
                Text("${if (d.vehicleType == "BIKE") "Bike" else "Car"} · ${d.title}",
                    fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text("${d.year} • ${d.km} km • ${d.fuel} • ${d.transmission}", fontSize = 13.sp)
                Text("${d.city}, ${d.state} • PIN ${d.pincode}", fontSize = 13.sp)
                Text(formatPaise(d.pricePaise), fontSize = 22.sp, color = BbNavy, fontWeight = FontWeight.Bold)
                if (d.description.isNotBlank()) Text(d.description, fontSize = 13.sp)
            }
        }
        item {
            Card(Modifier.padding(horizontal = 16.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("Seller contact", fontWeight = FontWeight.SemiBold)
                    val c = d.sellerContact
                    if (d.isOwner) {
                        Text("This is your listing", fontSize = 13.sp)
                    } else if (c.unmasked) {
                        Text("📞 ${c.phone}", fontSize = 15.sp)
                        Text("✉️ ${c.email}", fontSize = 15.sp)
                    } else {
                        Text("📞 ${c.phoneMasked}", fontSize = 15.sp)
                        Text("✉️ ${c.emailMasked}", fontSize = 15.sp)
                        Spacer(Modifier.height(8.dp))
                        Button(
                            onClick = {
                                unmasking = true; err = null
                                scope.launch {
                                    try {
                                        val r = ApiClient.api.unmask(mapOf("listing_id" to d.id))
                                        onUnmasked(d.copy(sellerContact = r.seller.copy(unmasked = true)))
                                    } catch (e: Exception) {
                                        err = if (e.message?.contains("402") == true)
                                            "No unmask credits — buy a Buyer Pack (₹299 = 9 contacts)" else "Unmask failed (KYC required)"
                                    } finally { unmasking = false }
                                }
                            },
                            enabled = !unmasking,
                            colors = ButtonDefaults.buttonColors(containerColor = BbSaffron),
                        ) { Text("Unmask contact (1 credit)") }
                    }
                }
            }
        }
        if (!d.isOwner) {
            item {
                Card(Modifier.padding(horizontal = 16.dp)) {
                    Column(Modifier.padding(12.dp)) {
                        Text("Make an offer", fontWeight = FontWeight.SemiBold)
                        Text("Allowed range: ${formatPaise(d.pricePaise)} – ${formatPaise(maxOffer)} (max 60% above list)",
                            fontSize = 12.sp)
                        Spacer(Modifier.height(6.dp))
                        OutlinedTextField(
                            value = offerText,
                            onValueChange = { offerText = it.filter(Char::isDigit).take(9) },
                            label = { Text("Your offer (₹)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true, modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(Modifier.height(8.dp))
                        Button(
                            onClick = {
                                err = null; msg = null
                                scope.launch {
                                    try {
                                        ApiClient.api.makeOffer(mapOf(
                                            "listing_id" to d.id,
                                            "amount_paise" to (offerText.toLongOrNull() ?: 0) * 100))
                                        msg = "Offer sent! The seller can now see your offer and contact details."
                                    } catch (e: Exception) {
                                        err = when {
                                            e.message?.contains("403") == true -> "Unmask the seller contact first"
                                            else -> "Offer rejected — must be within the allowed range"
                                        }
                                    }
                                }
                            },
                            enabled = (offerText.toLongOrNull() ?: 0) > 0,
                            colors = ButtonDefaults.buttonColors(containerColor = BbNavy),
                        ) { Text("Send offer") }
                        ErrorText(err)
                        msg?.let { Text(it, color = BbGreen, fontSize = 13.sp) }
                    }
                }
            }
        }
    }
}

@Composable
fun MyOffersTab() {
    var offers by remember { mutableStateOf<List<com.bharatbay.app.data.BuyerOffer>>(emptyList()) }
    LaunchedEffect(Unit) {
        try { offers = ApiClient.api.myOffers().offers } catch (_: Exception) { }
    }
    LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        items(offers) { o ->
            Card {
                Column(Modifier.padding(12.dp)) {
                    Text("“${o.listing_title}” — ${o.city}", fontWeight = FontWeight.Medium)
                    Text("You offered ${formatPaise(o.amountPaise)} (list ${formatPaise(o.listPricePaise)}) • ${o.status}",
                        fontSize = 13.sp)
                }
            }
        }
        if (offers.isEmpty()) item { Text("No offers yet.", fontSize = 13.sp) }
    }
}

@Composable
fun PacksTab(onPurchased: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var wallet by remember { mutableStateOf<com.bharatbay.app.data.Wallet?>(null) }
    var err by remember { mutableStateOf<String?>(null) }

    suspend fun load() { try { wallet = ApiClient.api.wallet() } catch (_: Exception) { } }
    suspend fun buy(kind: String) {
        val order = ApiClient.api.purchasePack(mapOf("kind" to kind))
        val launched = (context as? MainActivity)?.launchPaymentCheckout(
            order.razorpayOrderId,
            order.keyId,
            order.amountPaise,
        ) == true
        err = if (launched) {
            "Checkout opened. Credits are added only after Razorpay confirms payment to the server."
        } else {
            "Checkout could not be opened."
        }
        load()
        onPurchased()
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Card {
            Column(Modifier.padding(16.dp)) {
                Text("Unmask credits: ${wallet?.unmaskCredits ?: "-"}", fontWeight = FontWeight.Bold)
                Text("Listing credits: ${wallet?.listingCredits ?: "-"}", fontWeight = FontWeight.Bold)
                TextButton(onClick = { scope.launch { load() } }) { Text("Refresh wallet") }
            }
        }
        Button(
            onClick = {
                scope.launch {
                    try {
                        buy("BUYER_PACK")
                    } catch (e: Exception) {
                        err = if (e.message?.contains("503") == true)
                            "Payments are unavailable until Razorpay credentials and webhook are configured."
                        else "Purchase could not be started."
                    }
                }
            },
            colors = ButtonDefaults.buttonColors(containerColor = BbSaffron),
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Buyer Pack — ₹299 for 9 seller contacts") }
        Button(
            onClick = {
                scope.launch {
                    try {
                        buy("BUYER_EXTRA_UNMASKS")
                    } catch (e: Exception) {
                        err = if (e.message?.contains("503") == true)
                            "Payments are unavailable until Razorpay credentials and webhook are configured."
                        else "Purchase could not be started."
                    }
                }
            },
            colors = ButtonDefaults.buttonColors(containerColor = BbNavy),
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Top-up — ₹299 for 9 more contacts") }
        ErrorText(err)
        Text("Credits are granted only after Razorpay confirms payment to the server.",
            fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
