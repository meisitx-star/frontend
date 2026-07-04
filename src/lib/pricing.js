export function getPriceDetails(product = {}) {
  const currentPrice = Number(
    product?.price ??
    product?.discountPrice ??
    product?.salePrice ??
    product?.offerPrice ??
    product?.newPrice ??
    product?.currentPrice ??
    0
  ) || 0;

  const originalPriceValue = Number(
    product?.regularPrice ??
    product?.oldPrice ??
    product?.originalPrice ??
    product?.basePrice ??
    product?.previousPrice ??
    product?.priceBefore ??
    product?.listPrice ??
    null
  );

  const normalizedOriginal = Number.isFinite(originalPriceValue) && originalPriceValue > 0
    ? originalPriceValue
    : currentPrice;
  const hasDiscount = currentPrice > 0 && normalizedOriginal > 0 && currentPrice < normalizedOriginal;
  const savings = hasDiscount ? normalizedOriginal - currentPrice : 0;
  const savingsPercent = hasDiscount ? Math.round((savings / normalizedOriginal) * 100) : 0;

  return {
    currentPrice,
    originalPrice: normalizedOriginal,
    hasDiscount,
    savings,
    savingsPercent,
  };
}
