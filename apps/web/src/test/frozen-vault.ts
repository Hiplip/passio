/**
 * A whole vault, sealed on 2026-12-22 by the code that signed in with an email.
 *
 * Every value is a fixture for a made-up person. Never regenerate it: its only
 * job is to prove that a vault made before "Sign in with admin" still opens. If
 * a test against it fails, real vaults no longer open either.
 */
export const FROZEN = {
  email: "frozen-vault@example.test",
  password: "correct horse battery staple",
  authHash: "ynOR2d2ufLPUakoc07gugEnnxS_GKB9SgG32o60NM3A",
  protectedVaultKey: "v1.6D2ARfDdd58nz8Pu.MNvAQp_MM3Av4ZFQfpZXo9peOVK3Raxrp2rw01DDDQ8ozmn-KRaa_giwodxRwZEn",
  recoveryKey: "PASSIO-1-D2XK01-WS587K-HR05V7-Z4SQ8V-STB48D-WB6MYA-ESHVD5-CRWCV0",
  recoveryAuthHash: "EAvYl5vs7UB0Y2d5BEbz2ZnxN5nm_U6Uxr7baEHZKpU",
  recoveryWrappedVaultKey: "v1.wnl08ed_uynpZzzF.D5dQZao1mx8Qveoy4M3yqKclzJfoN4hhnjXP8T2U-TanGcft1cYtZAqKSSOB1Wiw",
  itemId: "0f5f1f0e-6f0b-4c36-9d5c-2f1f6a2f9a10",
  itemCiphertext: "v1.WaetDFAopem1s_XQ.AheGwfDVW39K5zNKCBhWC73qbSM8J22XfE9a2FEj_iqg7igfjjgkY70w0naNV03C_XfQlOcjZD1NjfnqB8UA_1zGbzNj1P780CwI5ulyGkZVX-YtGtI",
} as const;
