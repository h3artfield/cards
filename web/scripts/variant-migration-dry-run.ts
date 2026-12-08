/**
 * Migration dry run. Refuses every write.
 * There is nothing to roll back because no canonical variant ids were stored.
 */
console.log(
  JSON.stringify(
    {
      authorized: false,
      wroteFirestore: false,
      wroteShopify: false,
      rollback: "No canonical variant records were written. Existing barcodes, quantities, offers, and Shopify listings are unchanged. A future migration must snapshot cardLinkKey, quantity, and shopifyListing before any reassignment, and restore that snapshot to roll back.",
    },
    null,
    2,
  ),
);
