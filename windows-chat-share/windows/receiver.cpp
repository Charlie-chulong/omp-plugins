#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <appmodel.h>
#include <objbase.h>
#include <winrt/Windows.ApplicationModel.h>
#include <winrt/Windows.ApplicationModel.Activation.h>
#include <winrt/Windows.ApplicationModel.DataTransfer.h>
#include <winrt/Windows.ApplicationModel.DataTransfer.ShareTarget.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Storage.h>
#include <winrt/Windows.Storage.Streams.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <memory>
#include <new>
#include <string>
#include <string_view>

namespace {
namespace fs = std::filesystem;
using namespace winrt::Windows::ApplicationModel;
using namespace winrt::Windows::ApplicationModel::Activation;
using namespace winrt::Windows::ApplicationModel::DataTransfer;
using namespace winrt::Windows::ApplicationModel::DataTransfer::ShareTarget;
using namespace winrt::Windows::Storage;
using namespace winrt::Windows::Storage::Streams;

constexpr wchar_t packageName[] = L"OMP.Plugin.windows-chat-share";
constexpr uint32_t maxArchiveSize = 50 * 1024 * 1024;
constexpr uint32_t chunkSize = 64 * 1024;
constexpr std::array<uint8_t, 4> zipHeader{0x50, 0x4B, 0x03, 0x04};

struct Message {
    const wchar_t* en;
    const wchar_t* zh;

    const wchar_t* text() const noexcept {
        return PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_CHINESE ? zh : en;
    }
};

constexpr Message unavailable{
    L"Chat sharing is unavailable. Open OMP and check that the plugin is enabled.",
    L"聊天分享不可用。请打开 OMP，检查插件是否已启用。"};
constexpr Message invalidArchive{
    L"Share one ZIP file with a valid ZIP header.", L"请分享一份具有有效 ZIP 文件头的文件。"};
constexpr Message tooLarge{
    L"The shared ZIP exceeds the 50 MiB limit.", L"共享的 ZIP 超过 50 MiB 上限。"};
constexpr Message saveFailed{
    L"OMP could not save the shared file.", L"OMP 无法保存共享文件。"};
constexpr Message confirmationFailed{
    L"The file was saved, but Windows could not confirm the share. Check OMP before sharing it again.",
    L"文件已保存，但 Windows 未能确认转发。请先打开 OMP 查看。"};
constexpr Message openFailed{
    L"The file was saved. Open OMP manually to add it to a conversation.",
    L"文件已保存。请手动打开 OMP，再将它添加到对话。"};

bool equalOrdinal(std::wstring_view a, std::wstring_view b) noexcept {
    return a.size() == b.size() &&
        (a.empty() || CompareStringOrdinal(a.data(), static_cast<int>(a.size()),
            b.data(), static_cast<int>(b.size()), TRUE) == CSTR_EQUAL);
}

bool isZipName(std::wstring_view name) noexcept {
    constexpr std::wstring_view extension = L".zip";
    return name.size() >= extension.size() && equalOrdinal(name.substr(name.size() - extension.size()), extension);
}

std::string archiveDisplayName(std::wstring_view name) {
    if (name.size() > 255 || !isZipName(name) || name.find_first_of(L"\\/:*?\"<>|") != name.npos ||
        std::any_of(name.begin(), name.end(), [](wchar_t c) {
            return c < 0x20 || (c >= 0x7f && c <= 0x9f);
        })) {
        name = L"共享文件.zip";
    }
    return winrt::to_string(name);
}

fs::path moduleDirectory() {
    std::array<wchar_t, 32768> path;
    const auto length = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    winrt::check_bool(length > 0 && length < path.size());
    return fs::path(std::wstring_view(path.data(), length)).parent_path().lexically_normal();
}

winrt::file_handle openOrdinary(const fs::path& path, DWORD access, DWORD sharing, bool directory) {
    winrt::file_handle handle{CreateFileW(path.c_str(), access, sharing, nullptr, OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT | (directory ? FILE_FLAG_BACKUP_SEMANTICS : 0), nullptr)};
    winrt::check_bool(static_cast<bool>(handle));
    BY_HANDLE_FILE_INFORMATION info;
    winrt::check_bool(GetFileInformationByHandle(handle.get(), &info));
    if (GetFileType(handle.get()) != FILE_TYPE_DISK || (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) ||
        ((info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) != directory) {
        winrt::throw_hresult(HRESULT_FROM_WIN32(ERROR_INVALID_NAME));
    }
    return handle;
}

winrt::file_handle pinDirectory(const fs::path& path) {
    // Deny rename/removal while paths relative to this directory are in use.
    return openOrdinary(path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, true);
}

fs::path permitPath(std::string_view line) {
    if (line.ends_with('\r')) line.remove_suffix(1);
    if (line.empty() || line.find_first_of(std::string_view("\r\n\0", 3)) != line.npos) throw unavailable;
    const auto length = static_cast<int>(line.size());
    constexpr DWORD flags = MB_ERR_INVALID_CHARS;
    const int chars = MultiByteToWideChar(CP_UTF8, flags, line.data(), length, nullptr, 0);
    if (!chars) throw unavailable;
    std::wstring text(static_cast<size_t>(chars), L'\0');
    winrt::check_bool(MultiByteToWideChar(CP_UTF8, flags, line.data(), length, text.data(), chars) == chars);
    const fs::path path{text};
    if (!path.is_absolute() || text.starts_with(L"\\\\.\\") || path.relative_path().native().find(L':') != std::wstring::npos) {
        throw unavailable;
    }
    return path.lexically_normal();
}

struct Permit {
    fs::path exe;
    fs::path profile;
    winrt::file_handle nativeDirectory;
    winrt::file_handle receiverDirectory;
    winrt::file_handle marker;
    winrt::file_handle hostExe;
};

Permit openPermit(const fs::path& receiver) try {
    auto nativeDirectory = pinDirectory(receiver.parent_path());
    auto receiverDirectory = pinDirectory(receiver);
    auto marker = openOrdinary(receiver / L"enabled.txt", GENERIC_READ, FILE_SHARE_READ, false);
    LARGE_INTEGER size;
    winrt::check_bool(GetFileSizeEx(marker.get(), &size));
    if (size.QuadPart <= 0 || size.QuadPart > 256 * 1024) throw unavailable;
    const auto length = static_cast<DWORD>(size.QuadPart);
    std::string bytes(length, '\0');
    DWORD read;
    winrt::check_bool(ReadFile(marker.get(), bytes.data(), length, &read, nullptr) && read == length);
    std::string_view lines(bytes);
    if (lines.starts_with("\xef\xbb\xbf")) lines.remove_prefix(3);
    if (lines.ends_with('\n')) lines.remove_suffix(1);
    const auto separator = lines.find('\n');
    if (separator == lines.npos) throw unavailable;
    auto exe = permitPath(lines.substr(0, separator));
    auto profile = permitPath(lines.substr(separator + 1));
    const auto expected = profile / L"desktop-plugins" / L"data" / L"windows-chat-share" / L"native" / L"receiver";
    if (!equalOrdinal(receiver.native(), expected.native()) || !equalOrdinal(exe.extension().native(), L".exe")) {
        throw unavailable;
    }
    auto hostExe = openOrdinary(exe, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, false);
    return {std::move(exe), std::move(profile), std::move(nativeDirectory), std::move(receiverDirectory),
        std::move(marker), std::move(hostExe)};
} catch (const winrt::hresult_error&) {
    throw unavailable;
}

void writeAll(HANDLE file, const void* bytes, DWORD length) {
    DWORD written;
    winrt::check_bool(WriteFile(file, bytes, length, &written, nullptr));
    if (written != length) throw saveFailed;
}

winrt::file_handle createFile(const fs::path& path) {
    winrt::file_handle file{CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT, nullptr)};
    winrt::check_bool(static_cast<bool>(file));
    return file;
}

std::wstring newArchiveId() {
    GUID guid;
    winrt::check_hresult(CoCreateGuid(&guid));
    wchar_t text[39];
    if (StringFromGUID2(guid, text, 39) != 39) throw saveFailed;
    std::wstring id(text + 1, 36);
    for (auto& c : id) {
        if (c >= L'A' && c <= L'F') c += L'a' - L'A';
    }
    return id;
}

class PendingArchive {
public:
    explicit PendingArchive(const fs::path& inbox)
        : final_(inbox / newArchiveId()), partial_(final_.native() + L".partial"),
          zip_(partial_ / L"archive.zip"), name_(partial_ / L"name.txt") {
        winrt::check_bool(CreateDirectoryW(partial_.c_str(), nullptr));
        directory_ = openOrdinary(partial_, FILE_READ_ATTRIBUTES | DELETE, FILE_SHARE_READ | FILE_SHARE_WRITE, true);
    }

    ~PendingArchive() noexcept {
        if (committed_) return;
        DeleteFileW(name_.c_str());
        DeleteFileW(zip_.c_str());
        FILE_DISPOSITION_INFO disposition{TRUE};
        SetFileInformationByHandle(directory_.get(), FileDispositionInfo, &disposition, sizeof(disposition));
    }

    PendingArchive(const PendingArchive&) = delete;
    PendingArchive& operator=(const PendingArchive&) = delete;

    void commit(const IInputStream& input, std::string_view displayName) {
        {
            auto archive = createFile(zip_);
            copyZip(input, archive.get());
            auto name = createFile(name_);
            writeAll(name.get(), displayName.data(), static_cast<DWORD>(displayName.size()));
            winrt::check_bool(FlushFileBuffers(archive.get()));
            winrt::check_bool(FlushFileBuffers(name.get()));
        }
        // Publish the directory by handle so neither rename nor cleanup follows a replacement path.
        const auto nameBytes = static_cast<DWORD>(final_.native().size() * sizeof(wchar_t));
        const auto bytes = static_cast<DWORD>(sizeof(FILE_RENAME_INFO)) + nameBytes;
        const auto buffer = std::make_unique_for_overwrite<std::byte[]>(bytes);
        const auto rename = ::new (buffer.get()) FILE_RENAME_INFO{};
        rename->FileNameLength = nameBytes;
        std::memcpy(buffer.get() + offsetof(FILE_RENAME_INFO, FileName), final_.c_str(), nameBytes + sizeof(wchar_t));
        winrt::check_bool(SetFileInformationByHandle(directory_.get(), FileRenameInfo, rename, bytes));
        committed_ = true;
    }

private:
    static void copyZip(const IInputStream& input, HANDLE archive) {
        const Buffer buffer{chunkSize};
        auto header = input.ReadAsync(buffer, static_cast<uint32_t>(zipHeader.size()), InputStreamOptions::None).get();
        if (header.Length() != zipHeader.size() || !std::equal(zipHeader.begin(), zipHeader.end(), header.data())) {
            throw invalidArchive;
        }
        writeAll(archive, zipHeader.data(), static_cast<DWORD>(zipHeader.size()));
        for (uint32_t remaining = maxArchiveSize - static_cast<uint32_t>(zipHeader.size());;) {
            buffer.Length(0);
            auto part = input.ReadAsync(buffer, std::min(chunkSize, remaining + 1), InputStreamOptions::None).get();
            const auto size = part.Length();
            if (!size) return;
            if (size > remaining) throw tooLarge;
            writeAll(archive, part.data(), size);
            remaining -= size;
        }
    }

    fs::path final_, partial_, zip_, name_;
    winrt::file_handle directory_;
    bool committed_ = false;
};

void saveSharedFile(const ShareOperation& operation, const fs::path& nativeDirectory) {
    const auto data = operation.Data();
    if (!data.Contains(StandardDataFormats::StorageItems())) throw invalidArchive;
    const auto items = data.GetStorageItemsAsync().get();
    if (items.Size() != 1) throw invalidArchive;
    const auto source = items.GetAt(0).try_as<StorageFile>();
    if (!source || !equalOrdinal(source.FileType(), L".zip")) throw invalidArchive;
    const auto stream = source.OpenReadAsync().get();
    if (stream.Size() > maxArchiveSize) throw tooLarge;
    const auto inbox = nativeDirectory / L"inbox";
    if (!CreateDirectoryW(inbox.c_str(), nullptr) && GetLastError() != ERROR_ALREADY_EXISTS) winrt::throw_last_error();
    const auto directory = pinDirectory(inbox);
    PendingArchive(inbox).commit(stream.GetInputStreamAt(0), archiveDisplayName(source.Name()));
}

bool launchOmp(const Permit& permit) {
    // This is a one-shot process; these changes only affect its own child.
    if (!SetEnvironmentVariableW(L"OMP_ELECTRON_USER_DATA_DIR", permit.profile.c_str()) ||
        (!SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", nullptr) && GetLastError() != ERROR_ENVVAR_NOT_FOUND)) {
        return false;
    }
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION process;
    if (!CreateProcessW(permit.exe.c_str(), nullptr, nullptr, nullptr, FALSE, 0, nullptr,
        permit.exe.parent_path().c_str(), &startup, &process)) return false;
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return true;
}

void warn(const Message& message) noexcept {
    MessageBoxW(nullptr, message.text(), L"OMP", MB_OK | MB_ICONWARNING);
}

void reportError(const ShareOperation& operation, const Message& message) noexcept {
    try {
        operation.ReportError(message.text());
    } catch (const winrt::hresult_error&) {
        warn(message);
    }
}

int receiveShare(const ShareOperation& operation, const fs::path& receiver) {
    bool saved = false;
    try {
        operation.ReportStarted();
        auto permit = openPermit(receiver);
        saveSharedFile(operation, receiver.parent_path());
        saved = true;
        operation.ReportDataRetrieved();
        operation.ReportCompleted();
        permit.marker.close();
        if (launchOmp(permit)) return 0;
        warn(openFailed);
    } catch (const Message& message) {
        reportError(operation, message);
    } catch (...) {
        if (saved) warn(confirmationFailed);
        else reportError(operation, saveFailed);
    }
    return 1;
}

std::wstring currentAumid() {
    UINT32 size = 0;
    if (GetCurrentApplicationUserModelId(&size, nullptr) != ERROR_INSUFFICIENT_BUFFER || size < 2) return {};
    std::wstring aumid(size, L'\0');
    if (GetCurrentApplicationUserModelId(&size, aumid.data()) != ERROR_SUCCESS) return {};
    aumid.resize(size - 1);
    return aumid;
}

void appendJsonString(std::string& json, std::wstring_view value) {
    constexpr char hex[] = "0123456789abcdef";
    json += '"';
    for (const unsigned char c : winrt::to_string(value)) {
        if (c == '"' || c == '\\') json += '\\';
        if (c < 0x20) {
            json += "\\u00";
            json += hex[c >> 4];
            json += hex[c & 15];
        } else {
            json += static_cast<char>(c);
        }
    }
    json += '"';
}

int checkRegistration(const PackageId& id, const std::wstring& aumid, const fs::path& receiver) {
    const auto external = Package::Current().EffectiveExternalLocation();
    if (!external || !equalOrdinal(fs::path(external.Path().c_str()).lexically_normal().native(), receiver.native())) return 2;
    const auto version = id.Version();
    std::string json = "{\"name\":";
    appendJsonString(json, id.Name());
    json += ",\"publisher\":";
    appendJsonString(json, id.Publisher());
    json += ",\"version\":\"" + std::to_string(version.Major) + '.' + std::to_string(version.Minor) + '.' +
        std::to_string(version.Build) + '.' + std::to_string(version.Revision) + "\",\"aumid\":";
    appendJsonString(json, aumid);
    json += "}\n";
    writeAll(GetStdHandle(STD_OUTPUT_HANDLE), json.data(), static_cast<DWORD>(json.size()));
    return 0;
}
}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR commandLine, int) {
    const bool probe = std::wstring_view(commandLine) == L"--registration-check";
    try {
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        const auto id = Package::Current().Id();
        const auto aumid = currentAumid();
        if (id.Name() != packageName || aumid != std::wstring(id.FamilyName()) + L"!Share") return 2;
        const auto receiver = moduleDirectory();
        if (probe) return checkRegistration(id, aumid, receiver);
        const auto args = AppInstance::GetActivatedEventArgs();
        if (args && args.Kind() == ActivationKind::ShareTarget) {
            return receiveShare(args.as<IShareTargetActivatedEventArgs>().ShareOperation(), receiver);
        }
        if (!args || args.Kind() == ActivationKind::Launch) {
            const auto permit = openPermit(receiver);
            if (launchOmp(permit)) return 0;
            warn(unavailable);
        }
    } catch (const Message& message) {
        if (!probe) warn(message);
    } catch (...) {
        if (!probe) return 1;
    }
    return probe ? 2 : 1;
}
