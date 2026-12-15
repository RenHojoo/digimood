package com.digimood.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Saves a backup through the system file picker, or hands it to the share sheet. */
@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    // Must match the <cache-path> in res/xml/file_paths.xml.
    private static final String TEMP_DIR = "digimood-export";

    // Staged file awaiting the file picker's result; kept across process death.
    private String pendingExportPath;

    @Override
    protected Bundle saveInstanceState() {
        Bundle state = new Bundle();
        if (pendingExportPath != null) state.putString("pendingExportPath", pendingExportPath);
        return state;
    }

    @Override
    protected void restoreState(Bundle state) {
        if (state != null) pendingExportPath = state.getString("pendingExportPath");
    }

    /** Writes the content to a fresh temp file, removing any left over from earlier exports. */
    private File stage(String content, String filename) throws Exception {
        File dir = new File(getContext().getCacheDir(), TEMP_DIR);
        File[] stale = dir.listFiles();
        if (stale != null) for (File f : stale) f.delete();
        dir.mkdirs();
        // Only the file name is used, so a crafted name cannot escape the temp dir.
        File file = new File(dir, new File(filename).getName());
        try (OutputStream os = new FileOutputStream(file)) {
            os.write(content.getBytes(StandardCharsets.UTF_8));
        }
        return file;
    }

    private void discardPendingExport() {
        if (pendingExportPath != null) {
            new File(pendingExportPath).delete();
            pendingExportPath = null;
        }
    }

    @PluginMethod
    public void export(PluginCall call) {
        String content = call.getString("content");
        String filename = call.getString("filename", "export.json");
        if (content == null) {
            call.reject("No content provided");
            return;
        }

        try {
            pendingExportPath = stage(content, filename).getAbsolutePath();
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            startActivityForResult(call, intent, "onExportResult");
        } catch (Exception e) {
            discardPendingExport();
            call.reject("Failed to prepare export", e);
        }
    }

    @ActivityCallback
    public void onExportResult(PluginCall call, ActivityResult result) {
        if (pendingExportPath == null) {
            call.reject("Export session expired");
            return;
        }

        Uri destination = result.getResultCode() == Activity.RESULT_OK && result.getData() != null
            ? result.getData().getData()
            : null;
        if (destination == null) {
            discardPendingExport();
            call.reject("Export cancelled");
            return;
        }

        try (FileInputStream in = new FileInputStream(pendingExportPath);
             OutputStream out = getContext().getContentResolver().openOutputStream(destination)) {
            if (out == null) {
                call.reject("Could not open destination file");
                return;
            }
            byte[] buffer = new byte[8192];
            int len;
            while ((len = in.read(buffer)) != -1) out.write(buffer, 0, len);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to write export file", e);
        } finally {
            discardPendingExport();
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        String content = call.getString("content");
        String filename = call.getString("filename", "export.json");
        String title = call.getString("title", "Share export");
        if (content == null) {
            call.reject("No content provided");
            return;
        }

        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", stage(content, filename));

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/json");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // The target app may still be reading the file after the chooser
            // returns, so it is left in place and removed by the next export.
            startActivityForResult(call, Intent.createChooser(send, title), "onShareResult");
        } catch (Exception e) {
            call.reject("Failed to prepare share", e);
        }
    }

    @ActivityCallback
    public void onShareResult(PluginCall call, ActivityResult result) {
        // The chooser reports success even when the user backs out, so there is
        // no reliable "cancelled" signal.
        call.resolve();
    }
}
