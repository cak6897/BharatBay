package com.bharatbay.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class OtpRequestResp(val otp_sent: Boolean = false, val dev_otp: String? = null)

@Serializable
data class TokenResp(val token: String, val user_id: Long)

@Serializable
data class User(
    val id: Long,
    val phone: String,
    val name: String = "",
    val email: String = "",
    val kyc_status: String = "UNVERIFIED",
)

@Serializable
data class KycInitResp(
    val kyc_status: String = "UNAVAILABLE",
    val provider_available: Boolean = false,
    val redirect_url: String? = null,
    val message: String? = null,
    val mock: Boolean = false,
    val session: String = "",
)

@Serializable
data class KycStatusResp(val kyc_status: String, val provider_available: Boolean = false)

@Serializable
data class CatalogEntry(val make: String, val model: String, val variant: String = "", val source: String = "")

@Serializable
data class CatalogResp(
    @SerialName("vehicle_type") val vehicleType: String,
    @SerialName("is_exhaustive") val isExhaustive: Boolean = false,
    val variants: List<CatalogEntry> = emptyList(),
)

@Serializable
data class CreateListingReq(
    @SerialName("vehicle_type") val vehicleType: String,
    val title: String,
    val make: String,
    val model: String,
    val year: Int,
    val km: Int,
    val fuel: String,
    val transmission: String,
    @SerialName("price_paise") val pricePaise: Long,
    val description: String,
    val pincode: String,
    val city: String,
    @SerialName("images_base64") val imagesBase64: List<String> = emptyList(),
)

@Serializable
data class Listing(
    val id: Long,
    @SerialName("vehicle_type") val vehicleType: String = "CAR",
    val title: String,
    val make: String = "",
    val model: String = "",
    val year: Int = 0,
    val km: Int = 0,
    val fuel: String = "",
    val transmission: String = "",
    @SerialName("price_paise") val pricePaise: Long = 0,
    val pincode: String = "",
    val city: String = "",
    val state: String = "",
    val status: String = "ACTIVE",
    @SerialName("expires_at") val expiresAt: String = "",
    val images: List<String> = emptyList(),
    val seller_name: String? = null,
)

@Serializable
data class ListingsResp(val listings: List<Listing> = emptyList())

@Serializable
data class SellerContact(
    val name: String = "Seller",
    val phone: String? = null,
    val email: String? = null,
    @SerialName("phone_masked") val phoneMasked: String? = null,
    @SerialName("email_masked") val emailMasked: String? = null,
    val unmasked: Boolean = false,
)

@Serializable
data class ListingDetail(
    val id: Long,
    @SerialName("vehicle_type") val vehicleType: String = "CAR",
    val title: String,
    val make: String = "",
    val model: String = "",
    val year: Int = 0,
    val km: Int = 0,
    val fuel: String = "",
    val transmission: String = "",
    val description: String = "",
    @SerialName("price_paise") val pricePaise: Long,
    val pincode: String = "",
    val city: String = "",
    val state: String = "",
    val images: List<String> = emptyList(),
    @SerialName("seller_contact") val sellerContact: SellerContact = SellerContact(),
    @SerialName("is_owner") val isOwner: Boolean = false,
)

@Serializable
data class Wallet(
    @SerialName("listing_credits") val listingCredits: Int,
    @SerialName("unmask_credits") val unmaskCredits: Int,
    val purchases: List<Purchase> = emptyList(),
)

@Serializable
data class Purchase(
    val id: Long,
    val kind: String,
    @SerialName("amount_paise") val amountPaise: Long,
    val status: String,
    val created_at: String = "",
)

@Serializable
data class PurchaseResp(
    @SerialName("purchase_id") val purchaseId: Long = 0,
    val status: String = "PENDING",
    @SerialName("razorpay_order_id") val razorpayOrderId: String? = null,
    @SerialName("amount_paise") val amountPaise: Long? = null,
    @SerialName("key_id") val keyId: String? = null,
)

@Serializable
data class SellerOffer(
    val id: Long,
    @SerialName("listing_id") val listingId: Long,
    val listing_title: String = "",
    @SerialName("list_price_paise") val listPricePaise: Long = 0,
    @SerialName("amount_paise") val amountPaise: Long,
    val status: String = "PENDING",
    @SerialName("buyer_name") val buyerName: String = "",
    @SerialName("buyer_phone") val buyerPhone: String = "",
    @SerialName("buyer_email") val buyerEmail: String = "",
    @SerialName("buyer_kyc") val buyerKyc: String = "",
    val created_at: String = "",
)

@Serializable
data class SellerDashboard(
    @SerialName("listing_credits") val listingCredits: Int,
    val listings: List<Listing> = emptyList(),
    val offers: List<SellerOffer> = emptyList(),
)

@Serializable
data class BuyerOffer(
    val id: Long,
    @SerialName("listing_id") val listingId: Long,
    val listing_title: String = "",
    @SerialName("list_price_paise") val listPricePaise: Long = 0,
    @SerialName("amount_paise") val amountPaise: Long,
    val status: String = "PENDING",
    val city: String = "",
)

@Serializable
data class OffersResp(val offers: List<BuyerOffer> = emptyList())

@Serializable
data class UnmaskResp(
    @SerialName("listing_id") val listingId: Long,
    val seller: SellerContact,
)
