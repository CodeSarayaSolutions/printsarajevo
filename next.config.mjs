const nextConfig = {
  devIndicators: false,
  webpack(config) {
    config.resolve.alias.canvas = false
    return config
  }
}
export default nextConfig


