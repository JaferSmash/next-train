import com.android.apksig.ApkSigner;
import java.io.*; import java.security.*; import java.security.cert.X509Certificate; import java.util.*;
public class Sign { public static void main(String[] a) throws Exception {
  KeyStore ks = KeyStore.getInstance("PKCS12"); ks.load(new FileInputStream(a[0]), a[1].toCharArray());
  PrivateKey k = (PrivateKey) ks.getKey("app", a[1].toCharArray());
  X509Certificate c = (X509Certificate) ks.getCertificate("app");
  ApkSigner.SignerConfig sc = new ApkSigner.SignerConfig.Builder("app", k, Collections.singletonList(c)).build();
  new ApkSigner.Builder(Collections.singletonList(sc)).setInputApk(new File(a[2])).setOutputApk(new File(a[3]))
    .setMinSdkVersion(24).setV1SigningEnabled(false).setV2SigningEnabled(true).build().sign();
  System.out.println("signed"); } }
