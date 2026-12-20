// Contact masking helpers — seller email + mobile are masked until a buyer
// unmasks (1 credit) or is the listing owner.

export function maskPhone(phone) {
  if (!phone || phone.length < 4) return '+91 ••••• ••••';
  const last4 = phone.slice(-4);
  return `+91 ••••• ${last4}`;
}

export function maskEmail(email) {
  if (!email || !email.includes('@')) return '•••••@•••••';
  const [local, domain] = email.split('@');
  const head = local.slice(0, 2);
  return `${head}${'•'.repeat(Math.max(3, local.length - 2))}@${domain}`;
}

export function maskSellerContact(user) {
  return {
    name: user.name || 'Seller',
    phone_masked: maskPhone(user.phone),
    email_masked: maskEmail(user.email),
  };
}
