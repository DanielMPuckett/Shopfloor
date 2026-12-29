/** The license of a package that ships with the app. */
export interface PackageLicense {
  name: string
  version: string
  license: string
  /** Empty when the package came without the text. */
  text: string
}
